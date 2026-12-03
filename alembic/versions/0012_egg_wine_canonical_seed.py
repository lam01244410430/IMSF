"""0012_egg_wine_canonical_seed - seed canonical ingredients 鸡蛋 + 黄酒
with aliases, backfill canonical_ingredient_id on the Chinese
recipe_ingredients rows.

Why: migration 0010 deliberately left 黄酒 (13 lines, the largest
unmatched item -- a distinct cooking wine, not a form of 料酒) and the
egg group for a follow-up decision. Lam ordered this migration on
2026-12-03, adding both as canonicals so ?ingredient=鸡蛋 and
?ingredient=黄酒 find the Chinese recipes.

Live counts verified against the live DB on 2026-12-03 (before this
migration): master_ingredients 41 (20 VN + 21 CN),
master_ingredient_aliases 49 (10 brand + 39). Egg group raw_names:
鸡蛋 3 lines, 蛋清 6 lines, 鸡蛋清 2 lines = 11 lines in 11 distinct
recipes. Wine group raw_names: 黄酒 13 lines, 花雕酒 3 lines = 16
lines in 16 distinct recipes. Expected backfill: 27 rows.

NOT aliased (same policy as 0010: distinct drinks / one-offs stay
unmatched): 白酒 (3 lines), 啤酒 (2), 高度白酒 (1), 米酒 (1).
花雕酒 IS an alias of 黄酒 (a type of yellow cooking wine, not a
separate drink), and 蛋清 / 鸡蛋清 ARE aliases of 鸡蛋 (forms of egg,
not separate ingredients).

Shelf lives mirror the Vietnamese analogues seeded by 0002 (same
convention as 0010, not invented values): 鸡蛋 mirrors Trứng gà
(category "trứng", zone "fridge", 21 days). 黄酒 mirrors 料酒
(category "gia vị", zone "pantry", 365 days).

Backfill: for every recipe_ingredients row whose recipe has
language='zh' and whose canonical_ingredient_id IS NULL, resolve the
raw_name with the same order as app.reconcile.resolve_canonical
(exact normalised canonical, then longest normalised alias that is a
prefix of the normalised raw_name) and set the id. The resolution is
implemented inline here -- data migrations must not import app code
that may drift -- and tests/test_p308_cn_canonical_seed.py
cross-checks the backfill against resolve_canonical. The UPDATE only
touches NULL rows, and the seed inserts use ON CONFLICT DO NOTHING, so
re-running the migration is a no-op.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-03
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

# (canonical_name, category, default_storage_zone,
#  default_shelf_life_days, [aliases])
SEEDS = [
    ("鸡蛋", "trứng", "fridge", 21, ["蛋清", "鸡蛋清"]),
    ("黄酒", "gia vị", "pantry", 365, ["花雕酒"]),
]

ALIASES = [(alias, name) for name, _, _, _, aliases in SEEDS
           for alias in aliases]


def _norm(name) -> str:
    """Same normalisation as app.reconcile.normalize_name: strip all
    whitespace, lowercase."""
    return "".join(str(name or "").split()).lower()


def _resolve(raw_name, master_map, alias_map):
    """Same order as app.reconcile.resolve_canonical (exact canonical,
    then longest alias that is a prefix of the raw name). No Qwen
    suggestion here -- the backfill must never invent a canonical.
    Returns the master_ingredients id or None."""
    entry = master_map.get(_norm(raw_name))
    if entry is not None:
        return entry
    norm = _norm(raw_name)
    best = None
    for alias, ingredient_id in alias_map.items():
        if norm.startswith(alias) and (
                best is None or len(alias) > len(best[0])):
            best = (alias, ingredient_id)
    return best[1] if best else None


def upgrade() -> None:
    conn = op.get_bind()
    # --- seed the 2 canonical ingredients (idempotent) -----------------
    conn.execute(
        text(
            "INSERT INTO master_ingredients (canonical_name, category,"
            " default_storage_zone, default_shelf_life_days)"
            " VALUES (:name, :category, :zone, :days)"
            " ON CONFLICT (canonical_name) DO NOTHING"
        ),
        [
            {"name": name, "category": category, "zone": zone,
             "days": days}
            for name, category, zone, days, _ in SEEDS
        ],
    )
    rows = conn.execute(
        text("SELECT id, canonical_name FROM master_ingredients")
    ).fetchall()
    by_name = {row.canonical_name: row.id for row in rows}
    missing = sorted({name for name, _, _, _, _ in SEEDS} - set(by_name))
    if missing:
        raise RuntimeError(
            "0012 seed: canonical ingredient(s) missing after insert: %s"
            % ", ".join(missing)
        )
    # --- seed the 3 aliases (idempotent) --------------------------------
    conn.execute(
        text(
            "INSERT INTO master_ingredient_aliases"
            " (master_ingredient_id, alias)"
            " VALUES (:ingredient_id, :alias)"
            " ON CONFLICT (master_ingredient_id, alias) DO NOTHING"
        ),
        [
            {"ingredient_id": by_name[name], "alias": alias}
            for alias, name in ALIASES
        ],
    )
    # --- backfill the Chinese recipe_ingredients rows ------------------
    master_map = {_norm(name): by_name[name]
                  for name in by_name}
    alias_rows = conn.execute(
        text("SELECT alias, master_ingredient_id"
             " FROM master_ingredient_aliases")
    ).fetchall()
    alias_map = {_norm(row.alias): row.master_ingredient_id
                 for row in alias_rows}
    cn_rows = conn.execute(
        text(
            "SELECT ri.id, ri.raw_name FROM recipe_ingredients ri"
            " JOIN community_recipes r ON r.id = ri.recipe_id"
            " WHERE r.language = 'zh'"
            " AND ri.canonical_ingredient_id IS NULL"
        )
    ).fetchall()
    updates = []
    for row_id, raw_name in cn_rows:
        ingredient_id = _resolve(raw_name, master_map, alias_map)
        if ingredient_id is not None:
            updates.append({"id": row_id, "canon": ingredient_id})
    if updates:
        conn.execute(
            text(
                "UPDATE recipe_ingredients"
                " SET canonical_ingredient_id = :canon"
                " WHERE id = :id AND canonical_ingredient_id IS NULL"
            ),
            updates,
        )
    print(f"0012 backfill: {len(updates)}/{len(cn_rows)} Chinese "
          f"ingredient rows assigned a canonical ingredient")


def downgrade() -> None:
    conn = op.get_bind()
    # FKs are ON DELETE SET NULL (recipe_ingredients, receipt_lines,
    # inventory_items) and ON DELETE CASCADE (aliases), so deleting the
    # ingredients restores the backfilled rows to NULL and removes the
    # aliases. Delete the aliases explicitly first for clarity.
    conn.execute(
        text(
            "DELETE FROM master_ingredient_aliases"
            " WHERE alias IN :aliases"
        ).bindparams(sa.bindparam("aliases", expanding=True)),
        {"aliases": [alias for alias, _ in ALIASES]},
    )
    conn.execute(
        text(
            "DELETE FROM master_ingredients"
            " WHERE canonical_name IN :names"
        ).bindparams(sa.bindparam("names", expanding=True)),
        {"names": [name for name, _, _, _, _ in SEEDS]},
    )
