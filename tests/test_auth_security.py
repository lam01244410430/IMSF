import uuid

import jwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials

from app.api.auth import RefreshIn, refresh
from app.auth import jwt_secret, mint_access_token, optional_auth, require_auth


def test_jwt_secret_fail_closed_when_missing_placeholder_or_short(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        jwt_secret()
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        mint_access_token(uuid.uuid4())

    for insecure in ("change-me-in-production", "change-me-to-a-random-secret", "short-secret"):
        monkeypatch.setenv("JWT_SECRET", insecure)
        with pytest.raises(RuntimeError, match="JWT_SECRET"):
            jwt_secret()


def test_jwt_secret_accepts_configured_random_value(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "0123456789abcdef0123456789abcdef")
    assert jwt_secret() == "0123456789abcdef0123456789abcdef"
    assert mint_access_token(uuid.uuid4())


@pytest.mark.parametrize("payload", (
    {"typ": "refresh"},
    {"typ": "refresh", "sub": "not-a-uuid"},
    {"typ": "refresh", "sub": None},
))
def test_refresh_rejects_malformed_subject(monkeypatch, payload):
    monkeypatch.setenv("JWT_SECRET", "0123456789abcdef0123456789abcdef")
    token = jwt.encode(payload, jwt_secret(), algorithm="HS256")
    with pytest.raises(HTTPException) as excinfo:
        refresh(RefreshIn(refresh_token=token))
    assert excinfo.value.status_code == 401
    assert excinfo.value.detail == "Invalid refresh token"


@pytest.mark.parametrize("payload", (
    {"typ": "access"},
    {"typ": "access", "sub": "not-a-uuid"},
    {"typ": "access", "sub": None},
    {"typ": "access", "sub": 1},
    {"typ": "access", "sub": []},
))
def test_access_auth_rejects_malformed_subject(monkeypatch, payload):
    monkeypatch.setenv("JWT_SECRET", "0123456789abcdef0123456789abcdef")
    token = jwt.encode(payload, jwt_secret(), algorithm="HS256")
    creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)

    with pytest.raises(HTTPException) as excinfo:
        require_auth(creds)
    assert excinfo.value.status_code == 401
    assert excinfo.value.detail == "Invalid token"
    assert optional_auth(creds) is None


@pytest.mark.parametrize("version", (True, 1.0, "1", [], {}))
def test_access_auth_rejects_malformed_version(monkeypatch, version):
    monkeypatch.setenv("JWT_SECRET", "0123456789abcdef0123456789abcdef")
    payload = {"typ": "access", "sub": str(uuid.uuid4()), "ver": version}
    token = jwt.encode(payload, jwt_secret(), algorithm="HS256")
    creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)

    with pytest.raises(HTTPException) as excinfo:
        require_auth(creds)
    assert excinfo.value.status_code == 401
    assert excinfo.value.detail == "Invalid token"
    assert optional_auth(creds) is None


@pytest.mark.parametrize("version", (True, 1.0, "1", [], {}))
def test_refresh_rejects_malformed_version(monkeypatch, version):
    monkeypatch.setenv("JWT_SECRET", "0123456789abcdef0123456789abcdef")
    payload = {"typ": "refresh", "sub": str(uuid.uuid4()), "ver": version}
    token = jwt.encode(payload, jwt_secret(), algorithm="HS256")

    with pytest.raises(HTTPException) as excinfo:
        refresh(RefreshIn(refresh_token=token))
    assert excinfo.value.status_code == 401
    assert excinfo.value.detail == "Invalid refresh token"
