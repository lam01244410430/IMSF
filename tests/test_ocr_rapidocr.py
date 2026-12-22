"""RapidOCR provider contract tests.

The OCR engine here is a fake test double; no real receipt pixels or model
output are used.
"""

import sys

import pytest

from app.ocr import run_ocr
import app.ocr as ocr_module
from app.ocr_rapidocr import RapidOCRClient, RapidOCRNotConfiguredError


def _box(x, y, w=80, h=20):
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]


class FakeEngine:
    def __init__(self, result):
        self.result = result
        self.calls = []

    def __call__(self, image_bytes):
        self.calls.append(image_bytes)
        return self.result, [0.01, 0.01, 0.01]


def test_rapidocr_shape_and_natural_reading_order():
    engine = FakeEngine([
        [_box(10, 100), "第二行", 0.99],
        [_box(120, 20, w=40), "4.00", 0.98],
        [_box(10, 18), "农夫山泉", 0.97],
    ])
    client = RapidOCRClient(engine=engine)

    out = client.recognize(b"image-bytes")

    assert engine.calls == [b"image-bytes"]
    assert out == {"raw_text": "农夫山泉 4.00\n第二行", "fields": {}}


def test_rapidocr_empty_result_shape():
    client = RapidOCRClient(engine=FakeEngine(None))
    assert client.recognize(b"image-bytes") == {"raw_text": "", "fields": {}}


def test_rapidocr_missing_package_is_configuration_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "rapidocr_onnxruntime", None)
    client = RapidOCRClient()
    with pytest.raises(RapidOCRNotConfiguredError):
        client.recognize(b"image-bytes")


def test_run_ocr_dispatches_rapidocr(monkeypatch):
    engine = FakeEngine([[_box(10, 10), "测试", 0.99]])
    monkeypatch.setattr(ocr_module, "_rapidocr_client", RapidOCRClient(engine=engine))
    assert run_ocr(b"image-bytes", provider="rapidocr") == {
        "raw_text": "测试",
        "fields": {},
    }
