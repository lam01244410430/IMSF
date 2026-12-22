"""Heuristic Chinese receipt parser used when no LLM service is available.

This parser is intentionally conservative: it only extracts totals, dates and
line items that are explicit in the OCR text. If no printed total or no item
line is found it raises HeuristicReceiptParseError rather than inventing
numbers. It is a data-collection/fallback path, not a claim of full receipt
understanding.
"""

from __future__ import annotations

import re
from datetime import datetime
from zoneinfo import ZoneInfo

SHANGHAI = ZoneInfo("Asia/Shanghai")


class HeuristicReceiptParseError(RuntimeError):
    """OCR text does not contain enough explicit receipt structure."""


# 实付 is the strongest evidence of the amount actually paid. 实收 can mean
# cash tendered on older receipts, so it is only a fallback after the printed
# amount due/total keywords.
TOTAL_PRIORITIES = (
    ("实付", 50),
    ("价税合计", 45),
    ("应付", 40),
    ("总计", 35),
    ("合计", 30),
    ("实收", 10),
)

DISCOUNT_WORDS = ("优惠", "折扣", "满减", "立减", "抵扣", "减免")
NON_STOCK_FEE_WORDS = ("袋费", "服务费", "包装费", "税费", "配送费")
PAYMENT_OR_META_WORDS = (
    "支付", "付款", "收款", "找零", "现金", "微信", "支付宝", "银行卡",
    "云闪付", "零钱", "收银员", "订单号", "小票号", "发票号码", "流水号",
    "会员号", "顾客", "电话", "地址", "门店号",
)
STORE_META_WORDS = (
    "电子发票", "发票", "小票", "欢迎光临", "收银", "订单", "单号",
    "时间", "日期", "打印", "商品名称", "品名", "单价", "数量", "金额",
)

UNITS = (
    "千克", "公斤", "kg", "KG", "克", "g", "斤", "两", "升", "L",
    "毫升", "ml", "mL", "件", "瓶", "盒", "袋", "包", "个", "只",
    "条", "杯", "支", "罐", "箱", "份", "碗", "盘", "桶", "块",
)
UNIT_PATTERN = "|".join(sorted((re.escape(unit) for unit in UNITS), key=len,
                               reverse=True))

COLUMN_HEADER_TOKENS = tuple(sorted((
    "商品名称", "项目名称", "规格型号", "商品", "品名", "项目", "名称",
    "规格", "型号", "条码", "货号", "数量", "单价", "金额", "小计",
    "总价", "单位", "（元）", "(元)", "元",
), key=len, reverse=True))

END_AMOUNT_RE = re.compile(
    r"^(?P<head>.*?)\s*(?:[¥￥]\s*)?"
    r"(?P<amount>(?<![:\d])-?\d[\d,]*(?:\.\d{1,2})?)\s*(?:元)?\s*$"
)
AMOUNT_RE = re.compile(r"-?\d[\d,]*(?:\.\d{1,2})?")
QTY_UNIT_RE = re.compile(
    rf"^(?P<name>.*?)(?P<qty>\d+(?:\.\d+)?)(?P<unit>{UNIT_PATTERN})\s*$"
)
SPACED_QTY_UNIT_RE = re.compile(
    rf"^(?P<name>.+?)\s+(?P<qty>\d+(?:\.\d+)?)\s+"
    rf"(?P<unit>{UNIT_PATTERN})\s*$"
)
X_QTY_RE = re.compile(
    r"^(?P<name>.+?)(?:\s+)?[xX×]\s*(?P<qty>\d+(?:\.\d+)?)"
    r"\s*(?P<unit>件|份|个|瓶|盒|袋|包)?\s*$"
)
TABLE_QTY_RE = re.compile(
    r"^(?P<name>.+?)\s+(?P<first>\d+(?:\.\d+)?)\s+"
    r"(?P<second>\d+(?:\.\d+)?)$"
)
TRAILING_COUNT_RE = re.compile(
    r"^(?P<name>.+?)\s+(?P<qty>\d+(?:\.\d+)?)$"
)

DATE_PATTERNS = (
    re.compile(
        r"(?P<y>20\d{2})\s*[-/.]\s*(?P<m>\d{1,2})\s*[-/.]\s*(?P<d>\d{1,2})"
        r"(?:\s+.*?)?"
        r"(?:(?P<h>\d{1,2})[:：](?P<minute>\d{2})(?:[:：](?P<s>\d{2}))?)?"
    ),
    re.compile(
        r"(?P<y>20\d{2})\s*年\s*(?P<m>\d{1,2})\s*月\s*(?P<d>\d{1,2})\s*日?"
        r"(?:\s*(?P<h>\d{1,2})[:：](?P<minute>\d{2})(?:[:：](?P<s>\d{2}))?)?"
    ),
)


def _number(value: str) -> float:
    return float(value.replace(",", ""))


def _clean(line: str) -> str:
    cleaned = re.sub(r"\s+", " ", line.replace("　", " ")).strip()
    # OCR sometimes separates a two-decimal currency amount across adjacent
    # boxes (`0 .80` or `0. 80`). Join only that narrow currency shape; do not
    # merge ordinary whitespace-separated quantity/price columns.
    cleaned = re.sub(r"(?<=\d)\s+(?=\.\d{1,2}(?!\d))", "", cleaned)
    return re.sub(r"(\d\.)\s+(\d{1,2})(?!\d)", r"\1\2", cleaned)


def _first_amount(text: str) -> float | None:
    cleaned = text.replace("¥", "").replace("￥", "")
    for match in AMOUNT_RE.finditer(cleaned):
        following = cleaned[match.end():match.end() + 1]
        # 合计(4件) / 共3件 often carries an item count before the money.
        # Percentages and discount-rate numbers are not currency amounts.
        if following in {"件", "个", "%", "折"}:
            continue
        return _number(match.group(0))
    return None


def _parse_datetime_text(line: str) -> str | None:
    for pattern in DATE_PATTERNS:
        match = pattern.search(line)
        if not match:
            continue
        parts = match.groupdict()
        try:
            dt = datetime(
                int(parts["y"]), int(parts["m"]), int(parts["d"]),
                int(parts.get("h") or 0), int(parts.get("minute") or 0),
                int(parts.get("s") or 0), tzinfo=SHANGHAI,
            )
        except ValueError:
            return None
        return dt.isoformat()
    return None


def _total_candidate(line: str) -> tuple[int, float] | None:
    # 优惠合计 is a discount subtotal, not the receipt total.
    if "优惠" in line and not any(key in line for key in ("实付", "应付", "总计")):
        return None
    for keyword, priority in TOTAL_PRIORITIES:
        index = line.find(keyword)
        if index < 0:
            continue
        amount = _first_amount(line[index + len(keyword):index + len(keyword) + 32])
        if amount is not None:
            return priority, amount
    return None


def _is_payment_or_meta(line: str) -> bool:
    return any(word in line for word in PAYMENT_OR_META_WORDS)


def _is_store_meta(line: str) -> bool:
    return any(word in line for word in STORE_META_WORDS)


def _discount_line(line: str) -> dict | None:
    if not any(word in line for word in DISCOUNT_WORDS):
        return None
    end = END_AMOUNT_RE.match(line)
    if not end:
        # A percentage/rate such as 8折 is not a currency amount; do not
        # invent one. Such a line is ignored rather than reconciled as money.
        return None
    amount = _number(end.group("amount"))
    raw_name = _clean(end.group("head")) or line
    return {
        "raw_name": raw_name,
        "quantity": 1,
        "unit": "项",
        "price": -abs(amount),
        "canonical_name": None,
        "is_stock_item": False,
    }


def _looks_like_size_not_quantity(quantity: float, unit: str) -> bool:
    """550ml/500g in a product name is usually packaging size, not quantity."""
    return unit.lower() in {"ml", "毫升", "g", "克"} and quantity >= 20 \
        and quantity.is_integer()


def _split_quantity(head: str, table_mode: str | None = None,
                    line_amount: float | None = None) -> tuple[str, float, str]:
    x_match = X_QTY_RE.match(head)
    if x_match:
        name = _clean(x_match.group("name"))
        quantity = float(x_match.group("qty"))
        unit = x_match.group("unit") or "件"
        if name:
            return name, quantity, unit

    for qty_unit_re in (QTY_UNIT_RE, SPACED_QTY_UNIT_RE):
        qty_unit = qty_unit_re.match(head)
        if qty_unit:
            name = _clean(qty_unit.group("name"))
            quantity = float(qty_unit.group("qty"))
            unit = qty_unit.group("unit")
            if name and not _looks_like_size_not_quantity(quantity, unit):
                return name, quantity, unit

    trailing_numeric_tokens = 0
    for token in reversed(head.split()):
        if re.fullmatch(r"\d+(?:\.\d+)?", token):
            trailing_numeric_tokens += 1
        else:
            break
    if trailing_numeric_tokens > 2:
        # Specification/barcode/tax columns can be numeric too. Without
        # positional OCR evidence there is no truthful way to know which of
        # three or more trailing numbers is the quantity.
        raise HeuristicReceiptParseError(
            "ambiguous numeric specification columns")

    table = TABLE_QTY_RE.match(head)
    if table:
        name = _clean(table.group("name"))
        first = float(table.group("first"))
        second = float(table.group("second"))
        # Chinese receipts commonly print unit-price / quantity / amount,
        # while some use quantity / unit-price / amount. Without a preserved
        # column header those two factors are symmetric: decimal formatting
        # does not prove which one is quantity (weight can be fractional) and
        # guessing can silently corrupt inventory. The only headerless
        # exceptions are equal columns, where both interpretations give the
        # same quantity, and zero-priced free items, where zero cannot be a
        # quantity. Anything inconsistent or ambiguous is parse failure, so
        # the worker preserves the receipt for review instead of inventing a
        # stock count.
        if table_mode == "quantity_first":
            quantity = first
        elif table_mode == "unit_price_first":
            quantity = second
        elif first == second and first > 0:
            quantity = first
        elif line_amount == 0 and first == 0 and second > 0:
            quantity = second
        elif line_amount == 0 and second == 0 and first > 0:
            quantity = first
        else:
            raise HeuristicReceiptParseError(
                "ambiguous quantity/unit-price columns")
        if name:
            return name, quantity, "件"

    trailing = TRAILING_COUNT_RE.match(head)
    if trailing:
        name = _clean(trailing.group("name"))
        quantity = float(trailing.group("qty"))
        if name and (table_mode == "quantity_only" or quantity == 1):
            return name, quantity, "件"
        raise HeuristicReceiptParseError(
            "ambiguous trailing numeric quantity")

    # Compact OCR can concatenate a bare quantity onto a measurement unit
    # (`牛奶250ml3`) or directly onto a Chinese name (`牛奶3`). Those endings
    # are ambiguous. Alphanumeric model suffixes such as `维生素B12` are not:
    # treating every final digit as a quantity marker would reject ordinary
    # product names on name/amount-only receipts.
    if re.search(r"\d$", head):
        compact_measurement_qty = re.search(
            r"(?:千克|公斤|kg|克|g|升|l|毫升|ml)\d+$", head, re.IGNORECASE)
        alphanumeric_model = re.search(r"[A-Za-z]\d+$", head)
        if compact_measurement_qty or not alphanumeric_model:
            raise HeuristicReceiptParseError(
                "ambiguous trailing numeric quantity")

    return head, 1, "件"


def _parse_item_line(line: str, table_mode: str | None = None) -> dict | None:
    end = END_AMOUNT_RE.match(line)
    if not end:
        return None
    head = _clean(end.group("head"))
    if not head or AMOUNT_RE.fullmatch(head):
        return None
    try:
        price = _number(end.group("amount"))
    except ValueError:
        return None
    raw_name, quantity, unit = _split_quantity(head, table_mode, price)
    raw_name = raw_name.strip(" ，,;；")
    if not raw_name:
        return None
    is_stock = not any(word in raw_name for word in NON_STOCK_FEE_WORDS)
    return {
        "raw_name": raw_name,
        "quantity": quantity,
        "unit": unit,
        "price": price,
        "canonical_name": None,
        "is_stock_item": is_stock,
    }


def _looks_like_column_header(compact: str) -> bool:
    residue = compact.strip(" /|_-—:：,，")
    for token in COLUMN_HEADER_TOKENS:
        residue = residue.replace(token, "")
    return not residue.strip(" /|_-—:：,，")


def _table_mode(lines: list[str]) -> str | None:
    for line in lines:
        compact = line.replace(" ", "")
        quantity_at = compact.find("数量")
        unit_price_at = compact.find("单价")
        amount_column = any(
            word in compact for word in ("金额", "小计", "总价"))
        header_like = (amount_column and not re.search(r"\d", compact)
                       and len(compact) <= 30
                       and _looks_like_column_header(compact))
        if quantity_at >= 0 and unit_price_at >= 0 and header_like:
            if quantity_at < unit_price_at:
                return "quantity_first"
            return "unit_price_first"
        if quantity_at >= 0 and header_like:
            return "quantity_only"
    return None


def parse_receipt_text(ocr_text: str,
                       canonical_names: list[str] | None = None,
                       timeout: float | None = None) -> dict:
    """Parse OCR text into the same contract as app.qwen.parse_receipt_text.

    ``canonical_names`` and ``timeout`` are accepted for signature
    compatibility; the heuristic never guesses canonical names and does no
    network I/O.
    """
    del canonical_names, timeout
    store_name = None
    purchased_at = None
    total_candidates: list[tuple[int, float]] = []
    lines: list[dict] = []

    cleaned_lines = [_clean(raw) for raw in (ocr_text or "").splitlines()]
    table_mode = _table_mode(cleaned_lines)

    for line in cleaned_lines:
        if not line:
            continue

        total = _total_candidate(line)
        if total is not None:
            total_candidates.append(total)
            continue

        parsed_dt = _parse_datetime_text(line)
        if parsed_dt is not None:
            if purchased_at is None:
                purchased_at = parsed_dt
            continue

        discount = _discount_line(line)
        if discount is not None:
            lines.append(discount)
            continue

        if _is_payment_or_meta(line):
            continue

        item = _parse_item_line(line, table_mode)
        if item is not None:
            lines.append(item)
            continue

        if store_name is None and not _is_store_meta(line):
            store_name = line.strip("*#-— ")

    if not total_candidates:
        raise HeuristicReceiptParseError(
            "no explicit receipt total found in OCR text")
    total_amount = max(total_candidates, key=lambda item: item[0])[1]
    if not any(line["is_stock_item"] for line in lines):
        raise HeuristicReceiptParseError(
            "no explicit receipt item lines found in OCR text")

    return {
        "store_name": store_name,
        "purchased_at": purchased_at,
        "total_amount": total_amount,
        "currency": "CNY",
        "lines": lines,
    }
