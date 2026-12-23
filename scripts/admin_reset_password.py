"""Admin-only password reset (reform plan SS7.4).

NOT an HTTP endpoint and NOT wired into the API: run it as a manual
operator command. It resets a user's password given an email plus a
temporary password, using the same argon2id hash function as the API
(app.passwords.hash_password).

There is no self-service password reset in v1 (no email infrastructure
to send a reset link). Interim process: admin runs this script, then
gives the temporary password to the user over a channel already
authenticated outside the system; the user logs in and (once the
change-password endpoint exists) changes it.

The temporary password is deliberately not a command-line option: argv
can leak through shell history, process listings and command-job logs.
Provide ``IMSF_ADMIN_RESET_PASSWORD`` through the operator environment
(for an Altare command job, a temporary secret variable removed after
use) or run interactively and type the hidden prompt twice.

Usage (from the repo root, database env already configured):
    .venv/bin/python scripts/admin_reset_password.py --email user@example.com

Output on success is only: ``password reset for <normalised email>``.
The password and the hash are NEVER printed or logged.

Phase C (contract §1.2): the reset also bumps ``auth_version`` (+1)
so every existing session of that user dies immediately.
"""

import argparse
import getpass
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import text  # noqa: E402

from app.db import get_engine  # noqa: E402
from app.passwords import hash_password  # noqa: E402


class PasswordInputError(ValueError):
    """The temporary password could not be read without exposing it."""


def read_temporary_password(prompt=getpass.getpass) -> str:
    """Read the reset password from a secret env var or a hidden prompt."""
    password = os.environ.get("IMSF_ADMIN_RESET_PASSWORD")
    if password is not None:
        return password
    try:
        first = prompt("Temporary password: ")
        second = prompt("Repeat temporary password: ")
    except (EOFError, KeyboardInterrupt) as exc:
        raise PasswordInputError(
            "set IMSF_ADMIN_RESET_PASSWORD or run interactively") from exc
    if first != second:
        raise PasswordInputError("password confirmation does not match")
    return first


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Admin-only: reset a user's password by email.")
    parser.add_argument("--email", required=True,
                        help="user email (normalised: strip + lowercase)")
    args = parser.parse_args()
    email = args.email.strip().lower()
    try:
        password = read_temporary_password()
    except PasswordInputError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    if not 8 <= len(password) <= 128:
        print("error: password must be 8-128 characters", file=sys.stderr)
        return 2
    engine = get_engine()
    with engine.begin() as conn:
        result = conn.execute(
            text("UPDATE users SET password_hash = :h,"
                 " auth_version = auth_version + 1 WHERE email = :e"),
            {"h": hash_password(password), "e": email},
        )
        if result.rowcount == 0:
            print(f"error: no user with email {email}", file=sys.stderr)
            return 1
    print(f"password reset for {email}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
