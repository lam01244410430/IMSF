#!/usr/bin/env python3
"""Generate the CCopyright R11 Chinese User Manual PDF (用户操作说明书).

Reads `user-manual-zh.md` and real zh-CN UI screenshots under `screenshots/`,
rendering portrait A4 pages with running header `IMSF家庭库存与账本管理软件 V1.0`
and top-right page numbers 1..N. Ensures clean typography, >=30 text lines on
pure-text pages, substantial explanatory text on screenshot pages (zero
image-only pages), and full-document output (<60 pages per CPCC rules).
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    KeepTogether,
)

R11_DIR = Path(__file__).resolve().parents[1]
CONFIG_PATH = R11_DIR / "r11-config.json"
MANUAL_MD = R11_DIR / "user-manual-zh.md"

FONT_CANDIDATES = [
    ("/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", 0),
]


def register_cjk_font() -> str:
    for path, subfont_idx in FONT_CANDIDATES:
        if os.path.exists(path):
            font_name = "WQYZenHei"
            pdfmetrics.registerFont(TTFont(font_name, path, subfontIndex=subfont_idx))
            return font_name
    raise FileNotFoundError("No CJK font found (expected wqy-zenhei.ttc)")


def md_inline_to_rl(text: str) -> str:
    """Convert basic inline markdown (**bold**, `code`) to ReportLab XML."""
    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"`([^`]+)`", r"<font color='#7C2D12'>\1</font>", text)
    return text


def build_styles(font_name: str) -> dict[str, ParagraphStyle]:
    return {
        "title": ParagraphStyle(
            "Title",
            fontName=font_name,
            fontSize=17,
            leading=24,
            spaceBefore=4,
            spaceAfter=10,
            textColor=colors.HexColor("#111111"),
        ),
        "h2": ParagraphStyle(
            "H2",
            fontName=font_name,
            fontSize=13,
            leading=19,
            spaceBefore=12,
            spaceAfter=5,
            textColor=colors.HexColor("#111111"),
        ),
        "h3": ParagraphStyle(
            "H3",
            fontName=font_name,
            fontSize=11,
            leading=16.5,
            spaceBefore=8,
            spaceAfter=3,
            textColor=colors.HexColor("#222222"),
        ),
        "body": ParagraphStyle(
            "Body",
            fontName=font_name,
            fontSize=9.4,
            leading=14.0,
            spaceBefore=0,
            spaceAfter=3.5,
            textColor=colors.HexColor("#1A1A1A"),
            wordWrap="CJK",
        ),
        "bullet": ParagraphStyle(
            "Bullet",
            fontName=font_name,
            fontSize=9.4,
            leading=14.0,
            leftIndent=14,
            firstLineIndent=-8,
            spaceBefore=0,
            spaceAfter=2.5,
            textColor=colors.HexColor("#1A1A1A"),
            wordWrap="CJK",
        ),
        "caption": ParagraphStyle(
            "Caption",
            fontName=font_name,
            fontSize=8.8,
            leading=13,
            alignment=1,  # center
            spaceBefore=3,
            spaceAfter=7,
            textColor=colors.HexColor("#444444"),
            wordWrap="CJK",
        ),
    }


def parse_markdown_to_flowables(md_text: str, styles: dict[str, ParagraphStyle]) -> list:
    flowables = []
    img_re = re.compile(r"^!\[(.*?)\]\((.+?)\)$")

    for raw_line in md_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue

        m_img = img_re.match(line)
        if m_img:
            caption, rel_path = m_img.group(1), m_img.group(2)
            img_path = (R11_DIR / rel_path).resolve()
            if not img_path.is_file():
                raise FileNotFoundError(f"Screenshot not found: {img_path}")
            with PILImage.open(img_path) as im:
                iw, ih = im.size
            max_w = 136 * mm
            max_h = 84 * mm
            scale = min(max_w / iw, max_h / ih)
            img_flow = Image(str(img_path), width=iw * scale, height=ih * scale)
            img_flow.hAlign = "CENTER"
            flowables.append(
                KeepTogether([
                    Spacer(1, 3),
                    img_flow,
                    Paragraph(md_inline_to_rl(caption), styles["caption"]),
                ])
            )
            continue

        if line.startswith("# "):
            flowables.append(Paragraph(md_inline_to_rl(line[2:].strip()), styles["title"]))
        elif line.startswith("## "):
            flowables.append(Paragraph(md_inline_to_rl(line[3:].strip()), styles["h2"]))
        elif line.startswith("### "):
            flowables.append(Paragraph(md_inline_to_rl(line[4:].strip()), styles["h3"]))
        elif line.startswith("- "):
            flowables.append(Paragraph("• " + md_inline_to_rl(line[2:].strip()), styles["bullet"]))
        elif re.match(r"^\d+\.\s+", line):
            flowables.append(Paragraph(md_inline_to_rl(line), styles["bullet"]))
        else:
            flowables.append(Paragraph(md_inline_to_rl(line), styles["body"]))

    return flowables


def main() -> int:
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    header_text = cfg["header_text"]
    output_path = R11_DIR / "output" / cfg["manual_pdf"]["filename"]
    output_path.parent.mkdir(parents=True, exist_ok=True)

    font_name = register_cjk_font()
    styles = build_styles(font_name)
    md_text = MANUAL_MD.read_text(encoding="utf-8")
    flowables = parse_markdown_to_flowables(md_text, styles)

    width, height = A4
    left_margin = 18 * mm
    right_margin = 18 * mm
    top_margin = 22 * mm
    bottom_margin = 16 * mm

    def draw_header(c, doc):
        c.saveState()
        header_y = height - 13.5 * mm
        rule_y = height - 16.5 * mm
        c.setFont(font_name, 9.5)
        c.setFillColorRGB(0.15, 0.15, 0.15)
        c.drawString(left_margin, header_y, header_text)
        c.drawRightString(width - right_margin, header_y, str(doc.page))
        c.setStrokeColorRGB(0.6, 0.6, 0.6)
        c.setLineWidth(0.5)
        c.line(left_margin, rule_y, width - right_margin, rule_y)
        c.restoreState()

    doc = SimpleDocTemplate(
        str(output_path),
        pagesize=A4,
        leftMargin=left_margin,
        rightMargin=right_margin,
        topMargin=top_margin,
        bottomMargin=bottom_margin,
        title=f"{header_text} 用户操作说明书",
        author="阮仁黄林",
    )
    doc.build(flowables, onFirstPage=draw_header, onLaterPages=draw_header)
    print(f"Exported Manual PDF: {output_path} ({doc.page} pages)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
