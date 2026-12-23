"""Household endpoints (design §5.1). Creator becomes owner.

Invitation codes are single-use secrets: the plaintext is returned only to
the owner who generated it, while the database stores just its SHA-256 hash.
"""

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.auth import Identity, require_auth
from app.currencies import SUPPORTED_CURRENCIES
from app.db import get_engine

router = APIRouter(prefix="/api/v2/households", tags=["households"])


INVITE_TTL = timedelta(days=7)
MAX_ACTIVE_INVITES_PER_HOUSEHOLD = 10


def _invite_code_hash(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def _membership_role(conn, household_id: uuid.UUID, user_id: uuid.UUID):
    return conn.execute(
        text("SELECT role FROM household_members"
             " WHERE household_id = :h AND user_id = :u"),
        {"h": household_id, "u": user_id},
    ).scalar_one_or_none()


def _require_household_owner(conn, household_id: uuid.UUID, user_id: uuid.UUID) -> None:
    if _membership_role(conn, household_id, user_id) != "owner":
        raise HTTPException(
            status_code=403,
            detail="Only the household owner can manage invitations and members")


def _household_response(row, role: str):
    return {"id": str(row[0]), "name": row[1], "default_currency": row[2],
            "timezone": row[3], "locale": row[4],
            "created_at": row[5].isoformat() if row[5] else None,
            "role": role}


class HouseholdIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    default_currency: str = "CNY"
    timezone: str = "Asia/Shanghai"
    locale: str = "zh-CN"

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


@router.post("", status_code=201)
def create_household(body: HouseholdIn,
                     ident: Identity = Depends(require_auth)):
    if body.default_currency not in SUPPORTED_CURRENCIES:
        raise HTTPException(status_code=400,
                            detail=f"default_currency must be one of {', '.join(SUPPORTED_CURRENCIES)}")
    engine = get_engine()
    with engine.begin() as conn:
        hid = conn.execute(
            text("INSERT INTO households (name, default_currency, timezone,"
                 " locale) VALUES (:n, :c, :tz, :loc) RETURNING id"),
            {"n": body.name, "c": body.default_currency,
             "tz": body.timezone, "loc": body.locale},
        ).scalar_one()
        conn.execute(
            text("INSERT INTO household_members (user_id, household_id, role)"
                 " VALUES (:u, :h, 'owner')"),
            {"u": ident.user_id, "h": hid},
        )
        row = conn.execute(
            text("SELECT id, name, default_currency, timezone, locale,"
                 " created_at FROM households WHERE id = :h"),
            {"h": hid},
        ).first()
    return _household_response(row, "owner")


@router.get("")
def list_households(ident: Identity = Depends(require_auth)):
    engine = get_engine()
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT h.id, h.name, h.default_currency, h.timezone,"
                 " h.locale, h.created_at, m.role FROM households h"
                 " JOIN household_members m ON m.household_id = h.id"
                 " WHERE m.user_id = :u ORDER BY h.created_at"),
            {"u": ident.user_id},
        ).all()
    return [_household_response(r, r[6]) for r in rows]


class HouseholdJoinIn(BaseModel):
    code: str = Field(min_length=16, max_length=128)

    @field_validator("code", mode="before")
    @classmethod
    def strip_code(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


@router.post("/{household_id}/invites", status_code=201)
def create_household_invite(household_id: uuid.UUID,
                            ident: Identity = Depends(require_auth)):
    """Create a single-use invite code; only the household owner may do so."""
    engine = get_engine()
    code = secrets.token_hex(12)
    expires_at = datetime.now(timezone.utc) + INVITE_TTL
    with engine.begin() as conn:
        _require_household_owner(conn, household_id, ident.user_id)
        # Serialize concurrent invite creation for this household so the
        # active-code bound is real rather than dependent on request timing.
        conn.execute(
            text("SELECT id FROM households WHERE id = :h FOR UPDATE"),
            {"h": household_id},
        )
        active_count = conn.execute(
            text("SELECT count(*) FROM household_invites"
                 " WHERE household_id = :h AND used_at IS NULL"
                 " AND expires_at > now()"),
            {"h": household_id},
        ).scalar_one()
        if active_count >= MAX_ACTIVE_INVITES_PER_HOUSEHOLD:
            raise HTTPException(
                status_code=409,
                detail="Too many active invitations for this household")
        invite_row = conn.execute(
            text("INSERT INTO household_invites"
                 " (household_id, code_hash, created_by_user_id, expires_at)"
                 " VALUES (:h, :hash, :u, :expires)"
                 " RETURNING id, created_at"),
            {"h": household_id, "hash": _invite_code_hash(code),
             "u": ident.user_id, "expires": expires_at},
        ).first()
        invite_id, created_at = invite_row
    return {
        "id": str(invite_id),
        "household_id": str(household_id),
        "code": code,
        "created_at": created_at.isoformat() if created_at else None,
        "expires_at": expires_at.isoformat(),
    }


@router.get("/{household_id}/members")
def list_household_members(household_id: uuid.UUID,
                           ident: Identity = Depends(require_auth)):
    """List member display names and roles for everyone in the household."""
    engine = get_engine()
    with engine.connect() as conn:
        if _membership_role(conn, household_id, ident.user_id) is None:
            raise HTTPException(
                status_code=403,
                detail="household_id does not belong to user")
        rows = conn.execute(
            text("SELECT u.id, u.name, m.role, m.joined_at"
                 " FROM household_members m JOIN users u ON u.id = m.user_id"
                 " WHERE m.household_id = :h"
                 " ORDER BY CASE WHEN m.role = 'owner' THEN 0 ELSE 1 END,"
                 " m.joined_at"),
            {"h": household_id},
        ).all()
    return [{
        "user_id": str(row[0]),
        "name": row[1],
        "role": row[2],
        "joined_at": row[3].isoformat() if row[3] else None,
        "is_self": row[0] == ident.user_id,
    } for row in rows]


@router.delete("/{household_id}/members/{user_id}", status_code=204)
def remove_household_member(household_id: uuid.UUID,
                            user_id: uuid.UUID,
                            ident: Identity = Depends(require_auth)):
    """Remove a non-owner member, or let that member leave the household."""
    engine = get_engine()
    with engine.begin() as conn:
        caller_role = _membership_role(conn, household_id, ident.user_id)
        if caller_role is None:
            raise HTTPException(
                status_code=403,
                detail="household_id does not belong to user")
        target_role = _membership_role(conn, household_id, user_id)
        if target_role is None:
            raise HTTPException(status_code=404, detail="Household member not found")
        is_self_leave = user_id == ident.user_id
        if not is_self_leave and caller_role != "owner":
            raise HTTPException(
                status_code=403,
                detail="Only the household owner can remove other members")
        if target_role == "owner":
            raise HTTPException(
                status_code=409,
                detail="The household owner cannot leave or be removed")
        conn.execute(
            text("DELETE FROM household_members"
                 " WHERE household_id = :h AND user_id = :u"),
            {"h": household_id, "u": user_id},
        )


@router.get("/{household_id}/invites")
def list_household_invites(household_id: uuid.UUID,
                           ident: Identity = Depends(require_auth)):
    """List active invite metadata for the owner; plaintext codes are never stored."""
    engine = get_engine()
    with engine.connect() as conn:
        _require_household_owner(conn, household_id, ident.user_id)
        rows = conn.execute(
            text("SELECT id, created_at, expires_at FROM household_invites"
                 " WHERE household_id = :h AND used_at IS NULL"
                 " AND expires_at > now() ORDER BY created_at"),
            {"h": household_id},
        ).all()
    return [{
        "id": str(row[0]),
        "household_id": str(household_id),
        "created_at": row[1].isoformat() if row[1] else None,
        "expires_at": row[2].isoformat() if row[2] else None,
    } for row in rows]


@router.delete("/{household_id}/invites/{invite_id}", status_code=204)
def revoke_household_invite(household_id: uuid.UUID,
                            invite_id: uuid.UUID,
                            ident: Identity = Depends(require_auth)):
    """Revoke an unused invite row; consumed rows stay as join accountability."""
    engine = get_engine()
    with engine.begin() as conn:
        _require_household_owner(conn, household_id, ident.user_id)
        result = conn.execute(
            text("DELETE FROM household_invites"
                 " WHERE household_id = :h AND id = :invite AND used_at IS NULL"),
            {"h": household_id, "invite": invite_id},
        )
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Invitation not found")


@router.post("/join")
def join_household(body: HouseholdJoinIn,
                   ident: Identity = Depends(require_auth)):
    """Join a household with a valid single-use invitation code."""
    engine = get_engine()
    try:
        with engine.begin() as conn:
            invite = conn.execute(
                text("SELECT id, household_id, expires_at, used_at"
                     " FROM household_invites WHERE code_hash = :hash"
                     " FOR UPDATE"),
                {"hash": _invite_code_hash(body.code)},
            ).first()
            if (invite is None or invite[3] is not None
                    or conn.execute(
                        text("SELECT :expires <= now()"),
                        {"expires": invite[2]},
                    ).scalar_one()):
                raise HTTPException(
                    status_code=404,
                    detail="Invitation code is invalid or expired")
            household_id = invite[1]
            if _membership_role(conn, household_id, ident.user_id) is not None:
                raise HTTPException(
                    status_code=409,
                    detail="Account is already a member of this household")
            conn.execute(
                text("INSERT INTO household_members (user_id, household_id, role)"
                     " VALUES (:u, :h, 'member')"),
                {"u": ident.user_id, "h": household_id},
            )
            conn.execute(
                text("UPDATE household_invites"
                     " SET used_by_user_id = :u, used_at = now()"
                     " WHERE id = :invite"),
                {"u": ident.user_id, "invite": invite[0]},
            )
            household = conn.execute(
                text("SELECT id, name, default_currency, timezone, locale,"
                     " created_at FROM households WHERE id = :h"),
                {"h": household_id},
            ).first()
    except IntegrityError as exc:
        raise HTTPException(
            status_code=409,
            detail="Account is already a member of this household") from exc
    if household is None:
        raise HTTPException(status_code=404, detail="Household not found")
    return _household_response(household, "member")
