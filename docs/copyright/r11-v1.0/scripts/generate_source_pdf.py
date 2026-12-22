#!/usr/bin/env python3
"""Generate the 60-page CCopyright R11 source code PDF from pinned git snapshot.

Reads project source files directly from git commit 75e03261670503e80911b516fb455e309532c2a4
(excluding tests, lockfiles, third-party dependencies, generated assets, and secrets) and
renders 60 portrait A4 pages (first 30 consecutive pages + last 30 consecutive pages),
52 code lines per page (>= 50 lines/page required by CPCC), with running header
`IMSF家庭库存与账本管理软件 V1.0` and top-right page numbers 1..60.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[4]
R11_DIR = Path(__file__).resolve().parents[1]
CONFIG_PATH = R11_DIR / "r11-config.json"

FONT_CANDIDATES = [
    ("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", 2),  # WenQuanYi Zen Hei Mono
    ("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", 0),  # WenQuanYi Zen Hei
]

INCLUDE_PREFIXES = (
    "app/",
    "worker/",
    "web/src/",
    "frontend/src/",
)
INCLUDE_EXTS = (".py", ".ts", ".tsx")
EXCLUDE_SUBSTRINGS = (
    ".test.",
    ".spec.",
    "/test/",
    "__tests__",
    "__mocks__",
    "node_modules/",
    ".venv/",
    "dist/",
    "package-lock.json",
    ".d.ts",
)

SECRET_PATTERN = re.compile(
    r"(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY)"
)


def register_cjk_mono_font() -> str:
    for path, subfont_idx in FONT_CANDIDATES:
        if os.path.exists(path):
            font_name = "WQYMono"
            pdfmetrics.registerFont(TTFont(font_name, path, subfontIndex=subfont_idx))
            return font_name
    raise FileNotFoundError("No CJK monospace font found (expected wqy-zenhei.ttc)")


def list_snapshot_files(commit: str) -> list[str]:
    raw = subprocess.check_output(
        ["git", "-C", str(ROOT), "ls-tree", "-r", "--name-only", commit],
        text=True,
    )
    files = []
    for path in raw.splitlines():
        if not path.startswith(INCLUDE_PREFIXES):
            continue
        if not path.endswith(INCLUDE_EXTS):
            continue
        if any(bad in path for bad in EXCLUDE_SUBSTRINGS):
            continue
        files.append(path)

    # Order deterministically: backend entry & core -> API routers -> jobs -> worker -> web -> mini program
    def sort_key(p: str) -> tuple[int, str]:
        if p == "app/main.py":
            return (0, p)
        if p.startswith("app/") and "/" not in p[4:]:
            return (1, p)
        if p.startswith("app/api/"):
            return (2, p)
        if p.startswith("app/jobs/"):
            return (3, p)
        if p.startswith("worker/"):
            return (4, p)
        if p == "web/src/main.tsx":
            return (5, p)
        if p == "web/src/App.tsx":
            return (6, p)
        if p.startswith("web/src/"):
            return (7, p)
        if p == "frontend/src/app.tsx":
            return (8, p)
        return (9, p)

    return sorted(files, key=sort_key)


def wrap_line(line: str, max_cols: int = 92) -> list[str]:
    """Wrap a code line cleanly considering CJK double-width characters."""
    line = line.replace("\t", "    ").rstrip("\r\n")
    if not line.strip():
        return []
    out: list[str] = []
    buf: list[str] = []
    cols = 0
    for ch in line:
        w = 2 if ord(ch) > 0x2E80 else 1
        if cols + w > max_cols and buf:
            out.append("".join(buf))
            buf = ["  ", ch]
            cols = 2 + w
        else:
            buf.append(ch)
            cols += w
    if buf:
        out.append("".join(buf))
    return out


def collect_code_lines(commit: str, files: list[str]) -> tuple[list[str], int]:
    all_lines: list[str] = []
    raw_nonempty_count = 0
    for path in files:
        content = subprocess.check_output(
            ["git", "-C", str(ROOT), "show", f"{commit}:{path}"],
            text=True,
            errors="replace",
        )
        if SECRET_PATTERN.search(content):
            raise RuntimeError(f"Potential secret detected in {path}; aborting export")
        file_lines = [ln for ln in content.splitlines() if ln.strip()]
        if not file_lines:
            continue
        raw_nonempty_count += len(file_lines)
        comment_prefix = "#" if path.endswith(".py") else "//"
        all_lines.append(f"{comment_prefix} ===== File: {path} =====")
        for ln in file_lines:
            all_lines.extend(wrap_line(ln))
    return all_lines, raw_nonempty_count


def render_pdf(
    output_path: Path,
    pages_lines: list[list[str]],
    header_text: str,
    font_name: str,
) -> None:
    width, height = A4  # 595.27 x 841.89 pt (portrait)
    c = canvas.Canvas(str(output_path), pagesize=A4)
    c.setTitle(f"{header_text} 源程序鉴别材料")
    c.setAuthor("阮仁黄林")

    left_margin = 16 * mm
    right_margin = 16 * mm
    header_y = height - 14 * mm
    rule_y = height - 17 * mm
    top_text_y = height - 22.5 * mm
    line_height = 13.6  # 52 lines * 13.6pt = 707.2pt, fits comfortably inside ~740pt body height

    for page_idx, lines in enumerate(pages_lines, start=1):
        # Running header: software name + version on left, page number on top-right
        c.setFont(font_name, 9.5)
        c.setFillColorRGB(0.15, 0.15, 0.15)
        c.drawString(left_margin, header_y, header_text)
        c.drawRightString(width - right_margin, header_y, str(page_idx))

        c.setStrokeColorRGB(0.6, 0.6, 0.6)
        c.setLineWidth(0.5)
        c.line(left_margin, rule_y, width - right_margin, rule_y)

        # Code body
        c.setFont(font_name, 8.2)
        c.setFillColorRGB(0.05, 0.05, 0.05)
        y = top_text_y
        for ln in lines:
            c.drawString(left_margin, y, ln)
            y -= line_height

        c.showPage()

    c.save()


def main() -> int:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    commit = cfg["snapshot_commit"]
    header_text = cfg["header_text"]
    total_pages = int(cfg["source_pdf"]["pages"])
    lines_per_page = int(cfg["source_pdf"]["lines_per_page"])
    half_pages = total_pages // 2
    output_path = R11_DIR / "output" / cfg["source_pdf"]["filename"]
    output_path.parent.mkdir(parents=True, exist_ok=True)

    font_name = register_cjk_mono_font()
    files = list_snapshot_files(commit)
    all_lines, raw_nonempty = collect_code_lines(commit, files)

    needed = total_pages * lines_per_page
    if len(all_lines) < needed:
        raise RuntimeError(f"Not enough code lines: {len(all_lines)} < {needed}")

    first_half = all_lines[: half_pages * lines_per_page]
    last_half = all_lines[-half_pages * lines_per_page :]
    selected = first_half + last_half

    pages_lines = [
        selected[i * lines_per_page : (i + 1) * lines_per_page]
        for i in range(total_pages)
    ]
    render_pdf(output_path, pages_lines, header_text, font_name)

    print(f"Snapshot commit : {commit}")
    print(f"Selected files  : {len(files)}")
    print(f"Raw non-empty   : {raw_nonempty} lines")
    print(f"Wrapped total   : {len(all_lines)} lines")
    print(f"Exported PDF    : {output_path} ({total_pages} pages x {lines_per_page} lines/page)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
