"""Tests for STRUCTURING_PROVIDER dispatch and error normalisation."""

import httpx
import pytest

import app.receipt_structuring as structuring
from app.qwen import QwenParseError
from app.receipt_structuring import (
    ReceiptStructuringError, StructuringConfigurationError, parse_receipt_text)


def test_default_provider_is_qwen(monkeypatch):
    monkeypatch.delenv("STRUCTURING_PROVIDER", raising=False)
    called = []

    def fake_qwen(text, canonical_names=None, timeout=None):
        called.append((text, canonical_names, timeout))
        return {"lines": [], "total_amount": None}

    monkeypatch.setattr(structuring, "_qwen_parse_receipt_text", fake_qwen)
    assert parse_receipt_text("abc", canonical_names=["鸡蛋"], timeout=1) == {
        "lines": [], "total_amount": None}
    assert called == [("abc", ["鸡蛋"], 1)]


def test_heuristic_provider_uses_local_parser(monkeypatch):
    monkeypatch.setenv("STRUCTURING_PROVIDER", "heuristic")
    parsed = parse_receipt_text(
        "测试店\n2026-11-20 09:12\n鸡蛋 1盒 12.80\n合计 12.80")
    assert parsed["total_amount"] == 12.80
    assert parsed["lines"][0]["canonical_name"] is None


def test_qwen_parse_error_is_structuring_error(monkeypatch):
    monkeypatch.setenv("STRUCTURING_PROVIDER", "qwen")

    def bad_qwen(*args, **kwargs):
        raise QwenParseError("bad json")

    monkeypatch.setattr(structuring, "_qwen_parse_receipt_text", bad_qwen)
    with pytest.raises(ReceiptStructuringError):
        parse_receipt_text("not parseable")


def test_qwen_connection_error_is_structuring_error(monkeypatch):
    monkeypatch.setenv("STRUCTURING_PROVIDER", "qwen")

    def unavailable_qwen(*args, **kwargs):
        raise httpx.ConnectError("ollama unavailable")

    monkeypatch.setattr(structuring, "_qwen_parse_receipt_text", unavailable_qwen)
    with pytest.raises(ReceiptStructuringError):
        parse_receipt_text("测试")


def test_heuristic_parse_error_is_structuring_error(monkeypatch):
    monkeypatch.setenv("STRUCTURING_PROVIDER", "heuristic")
    with pytest.raises(ReceiptStructuringError):
        parse_receipt_text("测试店\n鸡蛋 1盒 12.80")


def test_unknown_structuring_provider_is_configuration_error(monkeypatch):
    monkeypatch.setenv("STRUCTURING_PROVIDER", "unknown")
    with pytest.raises(StructuringConfigurationError):
        parse_receipt_text("测试")
