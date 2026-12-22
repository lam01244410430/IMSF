#!/bin/sh
set -eu

# Altare starts a fresh image for each deploy. Bring the database schema to
# the repository's Alembic head before accepting traffic. Migrations must
# remain backward-compatible with the previously running version.
python -m alembic upgrade head

exec python -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
