#!/usr/bin/env python3
"""Verify both generated CCopyright R11 PDFs against CPCC formatting rules."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import pdfplumber

R11_DIR = Path(__file__).resolve().parents[1]
CONFIG_PATH = R11_DIR / "r11-config.json"

SECRET_PATTERN = re.compile(
    r"(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY)"
)


def check_a4_portrait(page, label: str, idx: int, errors: list[str]) -> None:
    w, h = float(page.width), float(page.height)
    if not (590 <= w <= 600 and 838 <= h <= 846 and h > w):
        errors.append(f"{label} p.{idx}: not A4 portrait ({w:.1f}x{h:.1f})")


def verify_source_pdf(pdf_path: Path, cfg: dict) -> list[str]:
    errors: list[str] = []
    header = cfg["header_text"]
    expected_pages = int(cfg["source_pdf"]["pages"])
    min_lines = int(cfg["source_pdf"]["min_lines_per_page"])

    with pdfplumber.open(str(pdf_path)) as pdf:
        if len(pdf.pages) != expected_pages:
            errors.append(f"Source PDF page count is {len(pdf.pages)}, expected {expected_pages}")

        min_seen = 9999
        for idx, page in enumerate(pdf.pages, start=1):
            check_a4_portrait(page, "Source PDF", idx, errors)
            txt = page.extract_text() or ""
            if SECRET_PATTERN.search(txt):
                errors.append(f"Source PDF p.{idx}: potential secret pattern found")
            lines = [ln for ln in txt.splitlines() if ln.strip()]
            if not lines:
                errors.append(f"Source PDF p.{idx}: empty text")
                continue
            first = lines[0]
            if header not in first or not first.rstrip().endswith(str(idx)):
                errors.append(f"Source PDF p.{idx}: header/page-number mismatch: {first!r}")
            body_lines = len(lines) - 1
            min_seen = min(min_seen, body_lines)
            if body_lines < min_lines:
                errors.append(f"Source PDF p.{idx}: only {body_lines} code lines (< {min_lines})")

        print(f"[Source PDF] pages={len(pdf.pages)}, min_body_lines_per_page={min_seen}, size={pdf_path.stat().st_size:,} bytes")
    return errors


def verify_manual_pdf(pdf_path: Path, cfg: dict) -> list[str]:
    errors: list[str] = []
    header = cfg["header_text"]
    min_text_lines = int(cfg["manual_pdf"]["min_lines_per_page"])

    with pdfplumber.open(str(pdf_path)) as pdf:
        n_pages = len(pdf.pages)
        if n_pages == 0 or n_pages > 60:
            errors.append(f"Manual PDF page count {n_pages} out of range 1..60")

        total_images = 0
        pure_text_pages = 0
        min_pure_text_lines = 9999
        min_img_page_lines = 9999

        for idx, page in enumerate(pdf.pages, start=1):
            check_a4_portrait(page, "Manual PDF", idx, errors)
            txt = page.extract_text() or ""
            lines = [ln for ln in txt.splitlines() if ln.strip()]
            if not lines:
                errors.append(f"Manual PDF p.{idx}: empty text")
                continue
            first = lines[0]
            if header not in first or not first.rstrip().endswith(str(idx)):
                errors.append(f"Manual PDF p.{idx}: header/page-number mismatch: {first!r}")

            body_lines = len(lines) - 1
            n_imgs = len(page.images)
            total_images += n_imgs
            if n_imgs == 0:
                pure_text_pages += 1
                min_pure_text_lines = min(min_pure_text_lines, body_lines)
                if idx < n_pages and body_lines < min_text_lines:
                    errors.append(f"Manual PDF p.{idx} (text page): only {body_lines} lines (< {min_text_lines})")
            else:
                min_img_page_lines = min(min_img_page_lines, body_lines)
                if body_lines < 4:
                    errors.append(f"Manual PDF p.{idx} (image page): only {body_lines} text lines (image-only risk)")

        if total_images < 13:
            errors.append(f"Manual PDF has only {total_images} embedded images (expected 13 screenshots)")

        print(
            f"[Manual PDF] pages={n_pages}, total_images={total_images}, "
            f"pure_text_pages={pure_text_pages}, min_pure_text_lines={min_pure_text_lines}, "
            f"min_img_page_text_lines={min_img_page_lines}, size={pdf_path.stat().st_size:,} bytes"
        )
    return errors


def main() -> int:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    src_pdf = R11_DIR / "output" / cfg["source_pdf"]["filename"]
    man_pdf = R11_DIR / "output" / cfg["manual_pdf"]["filename"]

    errors = []
    errors.extend(verify_source_pdf(src_pdf, cfg))
    errors.extend(verify_manual_pdf(man_pdf, cfg))

    if errors:
        print("VERIFICATION FAILED:")
        for e in errors:
            print("  -", e)
        return 1

    print("ALL R11 PDF CHECKS PASSED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
