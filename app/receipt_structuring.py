"""Receipt structuring provider selection.

``STRUCTURING_PROVIDER`` defaults to ``qwen`` to preserve existing
installations. ``heuristic`` uses the deterministic local Chinese-receipt
parser; both providers return the same receipt-contract dictionary.
"""

from __future__ import annotations

import os

import httpx

from app.qwen import QwenParseError
from app.qwen import parse_receipt_text as _qwen_parse_receipt_text
from app.receipt_parse_heuristic import (
    HeuristicReceiptParseError,
    parse_receipt_text as _heuristic_parse_receipt_text,
)


class ReceiptStructuringError(RuntimeError):
    """Structuring could not produce the receipt contract from OCR text."""


class StructuringConfigurationError(RuntimeError):
    """The selected structuring provider/configuration is invalid."""


def structuring_provider() -> str:
    return os.environ.get("STRUCTURING_PROVIDER", "qwen").strip().lower() or "qwen"


def parse_receipt_text(ocr_text: str,
                       canonical_names: list[str] | None = None,
                       timeout: float | None = None) -> dict:
    """Parse OCR text with the configured structuring provider.

    Qwen connection/HTTP failures are normalised as structuring failures:
    after OCR text has been persisted, retrying the same unavailable or
    non-responsive structuring step as a new receipt job does not preserve
    more data and only delays the user-visible needs_review state.
    """
    provider = structuring_provider()
    if provider == "qwen":
        try:
            return _qwen_parse_receipt_text(
                ocr_text, canonical_names=canonical_names, timeout=timeout)
        except QwenParseError as exc:
            raise ReceiptStructuringError(f"Qwen parse failed: {exc}") from exc
        except (httpx.HTTPError, OSError) as exc:
            raise ReceiptStructuringError(
                f"Qwen structuring unavailable: {exc}") from exc
    if provider == "heuristic":
        try:
            return _heuristic_parse_receipt_text(
                ocr_text, canonical_names=canonical_names, timeout=timeout)
        except HeuristicReceiptParseError as exc:
            raise ReceiptStructuringError(
                f"heuristic receipt parse failed: {exc}") from exc
    raise StructuringConfigurationError(
        f"Unknown STRUCTURING_PROVIDER: {provider!r} (expected qwen | heuristic)")
