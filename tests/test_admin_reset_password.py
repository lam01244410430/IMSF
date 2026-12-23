"""Regression tests for the manual admin password-reset command."""

import subprocess
import sys

import pytest

from scripts import admin_reset_password as reset


def test_password_comes_from_secret_environment(monkeypatch):
    monkeypatch.setenv("IMSF_ADMIN_RESET_PASSWORD", "correct horse battery")

    def fail_prompt(_message):
        raise AssertionError("interactive prompt must not be used")

    assert reset.read_temporary_password(prompt=fail_prompt) == "correct horse battery"


def test_password_hidden_prompt_requires_confirmation(monkeypatch):
    monkeypatch.delenv("IMSF_ADMIN_RESET_PASSWORD", raising=False)
    answers = iter(["first-secret", "first-secret"])

    assert reset.read_temporary_password(prompt=lambda _message: next(answers)) == "first-secret"


def test_password_hidden_prompt_mismatch_fails_closed(monkeypatch):
    monkeypatch.delenv("IMSF_ADMIN_RESET_PASSWORD", raising=False)
    answers = iter(["first-secret", "different-secret"])

    with pytest.raises(reset.PasswordInputError, match="does not match"):
        reset.read_temporary_password(prompt=lambda _message: next(answers))


def test_password_input_eof_is_controlled(monkeypatch):
    monkeypatch.delenv("IMSF_ADMIN_RESET_PASSWORD", raising=False)

    def eof_prompt(_message):
        raise EOFError

    with pytest.raises(reset.PasswordInputError, match="IMSF_ADMIN_RESET_PASSWORD"):
        reset.read_temporary_password(prompt=eof_prompt)


def test_short_password_is_rejected_before_database_and_not_echoed(monkeypatch, capsys):
    monkeypatch.setenv("IMSF_ADMIN_RESET_PASSWORD", "short")
    monkeypatch.setattr(sys, "argv", ["admin_reset_password.py", "--email", "user@example.com"])

    def fail_engine():
        raise AssertionError("database must not be touched for invalid input")

    monkeypatch.setattr(reset, "get_engine", fail_engine)
    assert reset.main() == 2
    captured = capsys.readouterr()
    assert "8-128" in captured.err
    assert "short" not in captured.err
    assert "short" not in captured.out


def test_help_has_no_password_argument():
    result = subprocess.run(
        [sys.executable, "scripts/admin_reset_password.py", "--help"],
        check=False, capture_output=True, text=True,
    )
    assert result.returncode == 0
    assert "--password" not in result.stdout
    assert "--email" in result.stdout
