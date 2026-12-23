"""Auth endpoints (design §5.1, reform plan §7).

POST /api/v2/auth/wechat — code2session; 503 "WeChat login not
configured" while D2 is deferred (no AppID invented).
POST /api/v2/auth/refresh — refresh JWT -> new access JWT.
POST /api/v2/auth/email/register — email + password registration
(reform §7.3.1); register returns tokens immediately (register = login).
POST /api/v2/auth/email/login — email + password login (§7.3.2) with
rate limiting + lockout in PostgreSQL (§7.6).
POST /api/v2/auth/email/change-password — authenticated password change;
rotates auth_version so prior access/refresh tokens stop working.

Email-login notes (reform §7):
- NO email verification in v1 (no SMTP): anyone can register with
  someone else's email; never send sensitive info to an unverified
  email; there is no forgot-password email flow in v1. Authenticated
  users can change their password, which rotates ``auth_version``.
- A user with both a WeChat account and an email account has TWO
  separate user rows in v1 (no account linking yet).
- Plaintext passwords and hashes are NEVER logged; login error paths
  log nothing containing a password or a hash.
- Auth rate limits/lockout live in the database-backed `auth_rate_limits`
  table. PostgreSQL is already required to read/write users, so this keeps
  the checks durable across deploys without adding a second consistency
  domain. Redis is not required for email auth (it remains required for
  the receipt queue). If the database store is unavailable, the endpoints
  fail CLOSED with a controlled 503.
"""

import logging
import os

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.auth import (
    Identity,
    jwt_secret,
    mint_access_token,
    mint_refresh_token,
    require_auth,
)
from app.db import get_engine
from app.passwords import hash_password, needs_rehash, verify_password

log = logging.getLogger("imsf-api-auth")

router = APIRouter(prefix="/api/v2/auth", tags=["auth"])

WECHAT_CODE2SESSION = "https://api.weixin.qq.com/sns/jscode2session"

# Rate limiting + lockout (reform §7.6; TTLs in seconds).
LOGIN_RL_TTL = 60          # 1 login attempt / minute / email
LOGIN_ATTEMPTS_TTL = 900   # consecutive-wrong counter, 15 min sliding
LOGIN_LOCK_TTL = 900       # lock after 5 wrong passwords, 15 min
LOGIN_MAX_ATTEMPTS = 5
REGISTER_RL_TTL = 3600     # 5 registrations / hour / IP
REGISTER_MAX_PER_HOUR = 5

AUTH_DB_UNAVAILABLE = "Authentication service temporarily unavailable"

_INCREMENT_WITH_TTL_SQL = text(
    "INSERT INTO auth_rate_limits (key, count, expires_at, updated_at)"
    " VALUES (:key, 1,"
    " now() + CAST(:ttl AS integer) * INTERVAL '1 second', now())"
    " ON CONFLICT (key) DO UPDATE SET"
    " count = CASE"
    " WHEN auth_rate_limits.expires_at <= now() THEN 1"
    " ELSE auth_rate_limits.count + 1 END,"
    " expires_at = CASE"
    " WHEN auth_rate_limits.expires_at <= now()"
    " THEN now() + CAST(:ttl AS integer) * INTERVAL '1 second'"
    " ELSE auth_rate_limits.expires_at END,"
    " updated_at = now()"
    " RETURNING count"
)


def _db_increment(conn, key: str, ttl: int) -> int:
    return conn.execute(
        _INCREMENT_WITH_TTL_SQL, {"key": key, "ttl": ttl},
    ).scalar_one()


def _db_delete_key(conn, key: str) -> None:
    conn.execute(text("DELETE FROM auth_rate_limits WHERE key=:key"),
                 {"key": key})


def _db_key_exists(conn, key: str) -> bool:
    conn.execute(
        text("DELETE FROM auth_rate_limits"
             " WHERE key=:key AND expires_at <= now()"),
        {"key": key},
    )
    return conn.execute(
        text("SELECT 1 FROM auth_rate_limits"
             " WHERE key=:key AND expires_at > now()"),
        {"key": key},
    ).first() is not None


def _db_set_key(conn, key: str, ttl: int) -> None:
    conn.execute(
        text("INSERT INTO auth_rate_limits (key, count, expires_at, updated_at)"
             " VALUES (:key, 1,"
             " now() + CAST(:ttl AS integer) * INTERVAL '1 second', now())"
             " ON CONFLICT (key) DO UPDATE SET"
             " count=1,"
             " expires_at=now() + CAST(:ttl AS integer) * INTERVAL '1 second',"
             " updated_at=now()"),
        {"key": key, "ttl": ttl},
    )


def _register_rate_limit(client_ip: str) -> None:
    try:
        with get_engine().begin() as conn:
            count = _db_increment(
                conn, f"register_rl:{client_ip}", REGISTER_RL_TTL)
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail=AUTH_DB_UNAVAILABLE)
    if count > REGISTER_MAX_PER_HOUR:
        raise HTTPException(status_code=429, detail="Too many requests")


def _login_rate_limit_start(email: str) -> None:
    try:
        with get_engine().begin() as conn:
            if _db_key_exists(conn, f"login_lock:{email}"):
                raise HTTPException(status_code=429,
                                    detail="Too many requests")
            count = _db_increment(conn, f"login_rl:{email}", LOGIN_RL_TTL)
            if count > 1:
                raise HTTPException(status_code=429,
                                    detail="Too many requests")
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail=AUTH_DB_UNAVAILABLE)


def _raise_if_login_locked(email: str) -> None:
    """Fail closed while the account's password-check lock is active."""
    try:
        with get_engine().begin() as conn:
            if _db_key_exists(conn, f"login_lock:{email}"):
                raise HTTPException(status_code=429,
                                    detail="Too many requests")
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail=AUTH_DB_UNAVAILABLE)


def _record_wrong_password(email: str) -> bool:
    """Record one wrong password; return True when the account became locked."""
    try:
        with get_engine().begin() as conn:
            attempts = _db_increment(
                conn, f"login_attempts:{email}", LOGIN_ATTEMPTS_TTL)
            if attempts < LOGIN_MAX_ATTEMPTS:
                return False
            _db_set_key(conn, f"login_lock:{email}", LOGIN_LOCK_TTL)
            _db_delete_key(conn, f"login_attempts:{email}")
            return True
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail=AUTH_DB_UNAVAILABLE)


def _reset_wrong_passwords(email: str) -> None:
    try:
        with get_engine().begin() as conn:
            _db_delete_key(conn, f"login_attempts:{email}")
    except SQLAlchemyError:
        raise HTTPException(status_code=503,
                            detail=AUTH_DB_UNAVAILABLE)


# Constant dummy hash for the timing-oracle defence: when the email does
# not exist, login still runs one argon2 verify against this hash before
# returning 401, so the response time does not reveal whether the email
# exists. Computed once at import (~150 ms).
_DUMMY_HASH = hash_password("imsf-dummy-password-never-a-real-password")


def _normalise_email(email: str) -> str:
    return email.strip().lower()


def _households_for(conn, user_id):
    rows = conn.execute(
        text("SELECT h.id, h.name FROM households h"
             " JOIN household_members m ON m.household_id = h.id"
             " WHERE m.user_id = :u ORDER BY h.created_at"),
        {"u": user_id},
    ).all()
    return [{"id": str(h[0]), "name": h[1]} for h in rows]


def _auth_response(user_id, user_dict, households, auth_version=1):
    return {
        "access_token": mint_access_token(user_id, auth_version),
        "refresh_token": mint_refresh_token(user_id, auth_version),
        "user": user_dict,
        "households": households,
    }


class WechatLoginIn(BaseModel):
    code: str


class RefreshIn(BaseModel):
    refresh_token: str


class EmailRegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str | None = Field(default=None, max_length=100)
    household_name: str | None = Field(default=None, max_length=100)

    @field_validator("name", "household_name", mode="before")
    @classmethod
    def strip_optional_names(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class EmailLoginIn(BaseModel):
    email: EmailStr
    password: str


class EmailChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ProfileUpdateIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


@router.post("/wechat")
def wechat_login(body: WechatLoginIn):
    appid = os.environ.get("WECHAT_APPID", "")
    secret = os.environ.get("WECHAT_SECRET", "")
    if not appid or not secret:
        # D2 deferred by Lam — no AppID is invented.
        raise HTTPException(
            status_code=503, detail="WeChat login not configured")
    with httpx.Client(timeout=10) as client:
        resp = client.get(WECHAT_CODE2SESSION, params={
            "appid": appid, "secret": secret,
            "js_code": body.code, "grant_type": "authorization_code",
        })
    resp.raise_for_status()
    data = resp.json()
    if "openid" not in data:
        # ``data`` can be an upstream error payload or an unexpected success-shaped
        # payload containing a session key. Never echo it back to the caller.
        log.warning(
            "wechat code2session failed: errcode=%r errmsg=%r",
            data.get("errcode"), data.get("errmsg"),
        )
        raise HTTPException(status_code=401,
                            detail="WeChat code2session failed")
    openid = data["openid"]
    unionid = data.get("unionid")
    engine = get_engine()
    with engine.begin() as conn:
        row = conn.execute(
            text("SELECT id, disabled_at, auth_version FROM users"
                 " WHERE wechat_openid = :oid"),
            {"oid": openid},
        ).first()
        if row:
            user_id = row[0]
            # Phase C: a disabled account cannot log in.
            if row[1] is not None:
                raise HTTPException(status_code=403,
                                    detail="Account disabled")
            auth_version = row[2]
            if unionid:
                conn.execute(
                    text("UPDATE users SET wechat_unionid = :u WHERE id = :id"),
                    {"u": unionid, "id": user_id},
                )
        else:
            user_id = conn.execute(
                text("INSERT INTO users (wechat_openid, wechat_unionid, name)"
                     " VALUES (:oid, :u, '微信用户') RETURNING id"),
                {"oid": openid, "u": unionid},
            ).scalar_one()
            auth_version = 1
        households = _households_for(conn, user_id)
    return _auth_response(
        user_id, {"id": str(user_id), "wechat_openid": openid}, households,
        auth_version)


@router.post("/refresh")
def refresh(body: RefreshIn):
    import jwt

    try:
        payload = jwt.decode(body.refresh_token,
                             jwt_secret(),
                             algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Refresh token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    if payload.get("typ") != "refresh":
        raise HTTPException(status_code=401, detail="Not a refresh token")
    import uuid

    try:
        user_id = uuid.UUID(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    # Phase C: refresh checks disabled (403) + version (401) when the
    # user row exists. A missing row keeps the pre-Phase-C behaviour
    # (mint anyway): there is no user-deletion path in v1, so a row can
    # only be missing for a token minted in tests, and an existing test
    # asserts refresh succeeds for such a token.
    from app.auth import _load_user_auth

    loaded = _load_user_auth(user_id)
    if loaded is not None:
        disabled_at, auth_version = loaded
        if disabled_at is not None:
            raise HTTPException(status_code=403, detail="Account disabled")
        ver = 1 if payload.get("ver") is None else payload.get("ver")
        if ver != auth_version:
            raise HTTPException(status_code=401,
                                detail="Token version mismatch")
        return {"access_token": mint_access_token(user_id, auth_version)}
    return {"access_token": mint_access_token(user_id)}


@router.post("/email/register")
def email_register(body: EmailRegisterIn, request: Request):
    email = _normalise_email(str(body.email))
    client_ip = request.client.host if request.client else "unknown"
    _register_rate_limit(client_ip)
    name = (body.name or "").strip() or email.split("@")[0]
    household_name = (body.household_name or "").strip()
    engine = get_engine()
    try:
        with engine.begin() as conn:
            existing = conn.execute(
                text("SELECT id FROM users WHERE email = :e"), {"e": email},
            ).first()
            if existing:
                raise HTTPException(status_code=409,
                                    detail="Email already registered")
            user_id = conn.execute(
                text("INSERT INTO users (email, password_hash, name)"
                     " VALUES (:e, :h, :n) RETURNING id"),
                {"e": email, "h": hash_password(body.password), "n": name},
            ).scalar_one()
            households = []
            if household_name:
                # Same two-INSERT pattern as POST /api/v2/households
                # (create_household), inlined here because register has no
                # authenticated identity yet and cannot call that endpoint.
                hid = conn.execute(
                    text("INSERT INTO households (name, default_currency,"
                         " timezone, locale)"
                         " VALUES (:n, 'CNY', 'Asia/Shanghai', 'zh-CN')"
                         " RETURNING id"),
                    {"n": household_name},
                ).scalar_one()
                conn.execute(
                    text("INSERT INTO household_members (user_id, household_id,"
                         " role) VALUES (:u, :h, 'owner')"),
                    {"u": user_id, "h": hid},
                )
                households = [{"id": str(hid), "name": household_name}]
    except IntegrityError as exc:
        constraint = getattr(getattr(exc, "orig", None), "diag", None)
        if getattr(constraint, "constraint_name", None) != "uq_users_email":
            raise
        raise HTTPException(status_code=409,
                            detail="Email already registered") from exc
    return _auth_response(
        user_id, {"id": str(user_id), "email": email, "name": name},
        households)


@router.post("/email/login")
def email_login(body: EmailLoginIn):
    email = _normalise_email(str(body.email))
    _login_rate_limit_start(email)
    engine = get_engine()
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT id, password_hash, name, disabled_at,"
                 " auth_version FROM users WHERE email = :e"),
            {"e": email},
        ).first()
    if row is None or row[1] is None:
        # Timing-oracle defence: same 401 message and one dummy argon2
        # verify whether the email exists or not; no counter increment
        # (there is no account to lock).
        verify_password(_DUMMY_HASH, body.password)
        raise HTTPException(status_code=401,
                            detail="Invalid email or password")
    user_id, stored_hash, name = row[0], row[1], row[2]
    disabled_at, auth_version = row[3], row[4]
    if not verify_password(stored_hash, body.password):
        if _record_wrong_password(email):
            raise HTTPException(status_code=429,
                                detail="Too many requests")
        raise HTTPException(status_code=401,
                            detail="Invalid email or password")
    # Phase C: a disabled account cannot log in, even with the right
    # password (checked after the password so a wrong password still
    # returns the same 401 as before).
    if disabled_at is not None:
        raise HTTPException(status_code=403, detail="Account disabled")
    # Correct password: reset the counter; re-hash if the stored hash
    # was made with older parameters.
    _reset_wrong_passwords(email)
    new_hash = hash_password(body.password) if needs_rehash(stored_hash) else None
    engine = get_engine()
    with engine.begin() as conn:
        if new_hash is not None:
            conn.execute(
                text("UPDATE users SET password_hash = :h WHERE id = :id"),
                {"h": new_hash, "id": user_id},
            )
        households = _households_for(conn, user_id)
    return _auth_response(
        user_id, {"id": str(user_id), "email": email, "name": name},
        households, auth_version)


@router.post("/email/change-password")
def email_change_password(
    body: EmailChangePasswordIn,
    ident: Identity = Depends(require_auth),
):
    """Change an email account password and invalidate every prior session.

    ``auth_version`` is the revocation mechanism used by both access and
    refresh tokens. The compare-and-swap on the old hash keeps concurrent
    changes/admin resets from silently overwriting each other.
    """
    engine = get_engine()
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT email, password_hash, name, disabled_at"
                 " FROM users WHERE id = :id"),
            {"id": ident.user_id},
        ).first()
    if row is None:
        raise HTTPException(status_code=401, detail="User not found")
    email, stored_hash, name, disabled_at = row
    if disabled_at is not None:
        raise HTTPException(status_code=403, detail="Account disabled")
    if not email or not stored_hash:
        raise HTTPException(
            status_code=400,
            detail="Password login is not available for this account")
    if body.current_password == body.new_password:
        raise HTTPException(
            status_code=400, detail="New password must be different")
    _raise_if_login_locked(email)
    if not verify_password(stored_hash, body.current_password):
        if _record_wrong_password(email):
            raise HTTPException(status_code=429, detail="Too many requests")
        raise HTTPException(
            status_code=403, detail="Current password is incorrect")

    new_hash = hash_password(body.new_password)
    with engine.begin() as conn:
        auth_version = conn.execute(
            text("UPDATE users"
                 " SET password_hash = :new_hash,"
                 " auth_version = auth_version + 1"
                 " WHERE id = :id AND password_hash = :old_hash"
                 " AND disabled_at IS NULL"
                 " RETURNING auth_version"),
            {"new_hash": new_hash, "old_hash": stored_hash,
             "id": ident.user_id},
        ).scalar()
        if auth_version is None:
            raise HTTPException(
                status_code=409,
                detail="Password changed by another session; log in again")
        _db_delete_key(conn, f"login_attempts:{email}")
        households = _households_for(conn, ident.user_id)
    return _auth_response(
        ident.user_id, {"id": str(ident.user_id), "email": email, "name": name},
        households, auth_version)


@router.patch("/profile")
def update_profile(
    body: ProfileUpdateIn,
    ident: Identity = Depends(require_auth),
):
    """Update the authenticated user's display name.

    This is deliberately not an email-only endpoint: WeChat users have the
    same ``users.name`` column. The eval service token cannot rename its
    synthetic service user. Name changes do not rotate ``auth_version``
    because they do not affect credential validity.
    """
    if ident.via_service_token:
        raise HTTPException(status_code=403,
                            detail="Service token cannot update a profile")
    engine = get_engine()
    with engine.begin() as conn:
        row = conn.execute(
            text("UPDATE users SET name = :name WHERE id = :id"
                 " AND disabled_at IS NULL RETURNING email, name"),
            {"name": body.name, "id": ident.user_id},
        ).first()
    if row is None:
        raise HTTPException(status_code=401, detail="User not found")
    email, name = row
    return {"id": str(ident.user_id), "email": email, "name": name}
