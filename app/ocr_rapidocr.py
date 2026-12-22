"""RapidOCR ONNX Runtime receipt OCR provider.

The package and its models are imported lazily so the web app and worker can
start even when a deployment does not use this provider. Runtime OCR errors
are deliberately left as ordinary exceptions: the worker treats them as
transient provider failures and applies its bounded retry policy.
"""

from __future__ import annotations

from typing import Any


class RapidOCRNotConfiguredError(RuntimeError):
    """Raised when rapidocr-onnxruntime is not installed/importable."""


def _load_engine_class():
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError as exc:
        raise RapidOCRNotConfiguredError(
            "RapidOCR not configured: install rapidocr-onnxruntime"
        ) from exc
    return RapidOCR


def _box_geometry(box: Any) -> tuple[float, float, float]:
    """Return (centre y, minimum x, height) for a quadrilateral box."""
    try:
        ys = [float(point[1]) for point in box]
        xs = [float(point[0]) for point in box]
        height = max(max(ys) - min(ys), 1.0)
        return (min(ys) + max(ys)) / 2, min(xs), height
    except (TypeError, IndexError, ValueError):
        return 0.0, 0.0, 1.0


def _reading_lines(rows: list[tuple[tuple[float, float, float], str]]) -> list[str]:
    """Join fragments on the same visual line, then order lines top-to-bottom."""
    rows = sorted(rows, key=lambda item: (item[0][0], item[0][1]))
    groups: list[list[tuple[tuple[float, float, float], str]]] = []
    thresholds: list[float] = []
    for row in rows:
        y, _x, height = row[0]
        if groups and abs(y - thresholds[-1]) <= max(height, 12.0) * 0.65:
            groups[-1].append(row)
            # Keep a running centre so a slightly slanted receipt still groups
            # fragments belonging to the same printed line.
            thresholds[-1] = sum(item[0][0] for item in groups[-1]) / len(groups[-1])
        else:
            groups.append([row])
            thresholds.append(y)
    lines = []
    for group in groups:
        group.sort(key=lambda item: item[0][1])
        lines.append(" ".join(text for _geom, text in group))
    return lines


class RapidOCRClient:
    def __init__(self, engine=None):
        self._engine = engine

    def _get_engine(self):
        if self._engine is None:
            self._engine = _load_engine_class()()
        return self._engine

    def recognize(self, image_bytes: bytes) -> dict:
        """Return the shared OCR shape for one receipt image."""
        engine = self._get_engine()
        result, _elapse = engine(image_bytes)
        if not result:
            return {"raw_text": "", "fields": {}}

        rows = []
        for entry in result:
            if not isinstance(entry, (list, tuple)) or len(entry) < 2:
                continue
            box, text = entry[0], entry[1]
            text = str(text or "").strip()
            if text:
                rows.append((_box_geometry(box), text))
        return {
            "raw_text": "\n".join(_reading_lines(rows)),
            "fields": {},
        }
