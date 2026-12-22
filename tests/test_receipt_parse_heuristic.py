"""Tests for the heuristic Chinese receipt parser.

Every receipt string below is synthetic test data written for these tests;
it is not a real customer receipt.
"""

import pytest

from app.receipt_parse_heuristic import (
    HeuristicReceiptParseError, parse_receipt_text)


SUPERMARKET_TEXT = """
永辉超市（合成测试数据）
2026年11月20日 09:12
商品名称 数量 金额
农夫山泉 550ml 2瓶 4.00
鸡蛋 1盒 12.80
大米 5kg 1袋 32.50
青菜 0.5斤 6.80
会员优惠 5.00
合计 51.10
实付 51.10
微信支付 51.10
"""

RESTAURANT_TEXT = """
测试餐厅（合成测试数据）
2026/11/21 18:32:05
宫保鸡丁 1份 38.00
米饭 x2 6.00
服务费 2.00
总计 46.00
应付 46.00
支付宝支付 46.00
"""

E_INVOICE_TEXT = """
电子发票（合成测试数据）
测试便利店
开票日期：2026-11-22 10:05
项目名称 数量 金额
牛奶 250ml 3 12.00
苹果 0.80kg 8.80
合计金额 ￥20.80
"""


def test_supermarket_receipt_total_discount_quantities_and_datetime():
    parsed = parse_receipt_text(SUPERMARKET_TEXT)

    assert parsed["store_name"] == "永辉超市（合成测试数据）"
    assert parsed["purchased_at"] == "2026-11-20T09:12:00+08:00"
    assert parsed["total_amount"] == 51.10
    assert parsed["currency"] == "CNY"
    assert len(parsed["lines"]) == 5

    water = parsed["lines"][0]
    assert water == {
        "raw_name": "农夫山泉 550ml",
        "quantity": 2,
        "unit": "瓶",
        "price": 4.00,
        "canonical_name": None,
        "is_stock_item": True,
    }
    greens = parsed["lines"][3]
    assert greens["raw_name"] == "青菜"
    assert greens["quantity"] == 0.5
    assert greens["unit"] == "斤"

    discount = parsed["lines"][4]
    assert discount["raw_name"] == "会员优惠"
    assert discount["price"] == -5.00
    assert discount["is_stock_item"] is False
    assert sum(line["price"] for line in parsed["lines"]) == pytest.approx(51.10)


def test_restaurant_receipt_x_quantity_fees_and_paid_total_priority():
    parsed = parse_receipt_text(RESTAURANT_TEXT)

    assert parsed["store_name"] == "测试餐厅（合成测试数据）"
    assert parsed["purchased_at"] == "2026-11-21T18:32:05+08:00"
    assert parsed["total_amount"] == 46.00
    assert parsed["lines"][1]["raw_name"] == "米饭"
    assert parsed["lines"][1]["quantity"] == 2
    assert parsed["lines"][1]["unit"] == "件"
    assert parsed["lines"][2]["raw_name"] == "服务费"
    assert parsed["lines"][2]["is_stock_item"] is False
    assert sum(line["price"] for line in parsed["lines"]) == pytest.approx(46.00)


def test_einvoice_receipt_weight_trailing_count_and_yuan_symbol():
    parsed = parse_receipt_text(E_INVOICE_TEXT)

    assert parsed["store_name"] == "测试便利店"
    assert parsed["purchased_at"] == "2026-11-22T10:05:00+08:00"
    assert parsed["total_amount"] == 20.80
    milk, apple = parsed["lines"]
    assert milk["raw_name"] == "牛奶 250ml"
    assert milk["quantity"] == 3
    assert milk["unit"] == "件"
    assert milk["price"] == 12.00
    assert apple["raw_name"] == "苹果"
    assert apple["quantity"] == 0.8
    assert apple["unit"] == "kg"
    assert apple["price"] == 8.80


def test_compact_ocr_lines_without_spaces_still_parse():
    # Synthetic OCR-style text: RapidOCR often returns receipt lines without
    # the whitespace present in the printed layout.
    parsed = parse_receipt_text(
        "永辉超市\n2026-11-20 09:12\n农夫山泉550ml2瓶4.00\n"
        "鸡蛋1盒12.80\n大米5kg1袋32.50\n青菜1斤6.80\n合计56.10")
    assert parsed["total_amount"] == 56.10
    assert parsed["lines"][0]["raw_name"] == "农夫山泉550ml"
    assert parsed["lines"][0]["quantity"] == 2
    assert parsed["lines"][0]["unit"] == "瓶"
    assert sum(line["price"] for line in parsed["lines"]) == pytest.approx(56.10)


def test_missing_total_raises_parse_error():
    with pytest.raises(HeuristicReceiptParseError, match="total"):
        parse_receipt_text("测试店\n鸡蛋 1盒 12.80")


def test_missing_item_lines_raises_parse_error():
    with pytest.raises(HeuristicReceiptParseError, match="item lines"):
        parse_receipt_text("测试店\n2026-11-20 09:12\n合计 12.80")


def test_cash_received_does_not_override_printed_total():
    # Synthetic regression case: 实收 can be the cash tendered, so the printed
    # 合计/应付 total must win when both are present.
    parsed = parse_receipt_text(
        "测试店\n鸡蛋 1盒 12.80\n合计 12.80\n实收 20.00\n找零 7.20")
    assert parsed["total_amount"] == 12.80


def test_item_count_after_total_keyword_is_not_read_as_money():
    parsed = parse_receipt_text(
        "测试店\n鸡蛋 1盒 12.80\n合计(1件) ￥12.80")
    assert parsed["total_amount"] == 12.80


def test_discount_rate_is_not_invented_as_money():
    parsed = parse_receipt_text(
        "测试店\n鸡蛋 1盒 12.80\n会员8折\n合计 12.80")
    assert all("会员8折" not in line["raw_name"] for line in parsed["lines"])


def test_headerless_decimal_table_columns_are_not_guessed():
    # Synthetic conservative case: 3.50 can be a unit price, but a fractional
    # weight can also appear in the quantity column. Without the printed
    # header the parser must not invent inventory quantity evidence.
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text("测试店\n苹果 3.50 2 7.00\n合计 7.00")


def test_headerless_trailing_numeric_quantities_are_not_guessed():
    # Synthetic conservative case: the final 3 may be a quantity or part of
    # the product name/model in either spaced or compact OCR text.
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text("测试店\n牛奶 250ml 3 12.00\n合计 12.00")
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text("测试店\n牛奶250ml3 12.00\n合计 12.00")


def test_alphanumeric_product_model_suffix_is_not_quantity():
    # Synthetic regression case: name/amount-only receipts can contain model
    # suffixes such as vitamin B12; those are product names, not quantities.
    parsed = parse_receipt_text(
        "测试店\n维生素B12 25.00\n合计 25.00")
    assert parsed["lines"][0]["raw_name"] == "维生素B12"
    assert parsed["lines"][0]["quantity"] == 1


def test_whole_number_table_columns_use_printed_header_order():
    # Synthetic regression case: 2 × 3 = 6 is ambiguous unless the receipt
    # header says whether quantity or unit price comes first.
    parsed = parse_receipt_text(
        "测试店\n商品 数量 单价 金额\n苹果 2 3 6\n合计 6")
    assert parsed["lines"][0]["quantity"] == 2

    parsed = parse_receipt_text(
        "测试店\n商品 单价 数量 金额\n苹果 3 2 6\n合计 6")
    assert parsed["lines"][0]["quantity"] == 2


def test_subtotal_header_preserves_fractional_quantity_order():
    # Synthetic regression case: 小计 is a common amount-column label and must
    # preserve a quantity-first header just like 金额.
    parsed = parse_receipt_text(
        "测试店\n商品 数量 单价 小计\n苹果 0.5 20 10\n合计 10")
    assert parsed["lines"][0]["quantity"] == 0.5
    assert parsed["lines"][0]["price"] == 10


def test_header_allows_spec_column_and_currency_label():
    # Synthetic regression case: common receipt headers may include extra
    # specification columns and currency units without changing column order.
    parsed = parse_receipt_text(
        "测试店\n商品 规格 数量 单价 金额（元）\n苹果 2 3 6\n合计 6")
    assert parsed["lines"][0]["quantity"] == 2

    parsed = parse_receipt_text(
        "测试店\n商品 规格 单价 数量 金额(元)\n苹果 3 2 6\n合计 6")
    assert parsed["lines"][0]["quantity"] == 2


def test_numeric_spec_between_quantity_and_price_is_not_guessed():
    # Synthetic conservative case: OCR text has no column coordinates, so
    # `2 500 3` cannot prove whether 2 or 500 is quantity/specification.
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text(
            "测试店\n商品 数量 规格 单价 金额\n苹果 2 500 3 6\n合计 6")


def test_ambiguous_whole_number_table_columns_raise_parse_error():
    # Synthetic conservative case: without a header, choosing either 2 or 3
    # would invent inventory quantity evidence the receipt did not print.
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text("测试店\n苹果 2 3 6\n合计 6")


def test_free_item_zero_price_columns_do_not_block_parsing():
    # Synthetic regression case: zero cannot be a quantity, so the non-zero
    # column is safe to use even without a printed column header.
    parsed = parse_receipt_text(
        "测试店\n鸡蛋 1盒 12.00\n赠品 2 0 0\n合计 12.00")
    assert parsed["lines"][1]["quantity"] == 2
    assert parsed["lines"][1]["price"] == 0

    parsed = parse_receipt_text(
        "测试店\n鸡蛋 1盒 12.00\n赠品 0 2 0\n合计 12.00")
    assert parsed["lines"][1]["quantity"] == 2
    assert parsed["lines"][1]["price"] == 0


def test_zero_column_with_nonzero_line_amount_is_inconsistent():
    # Synthetic conservative case: neither quantity-first nor unit-price-first
    # can explain `2 0 6`; treating 2 as quantity would trust an OCR error.
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text("测试店\n苹果 2 0 6\n合计 6")
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text("测试店\n苹果 0 2 6\n合计 6")


def test_footer_mentions_do_not_count_as_column_header():
    # Synthetic regression case: footer prose mentioning table-column words
    # is not a column header, even when it mentions all three concepts.
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text(
            "测试店\n苹果 3.50 2 7.00\n"
            "温馨提示 数量单价以店内公示为准\n合计 7.00")
    with pytest.raises(HeuristicReceiptParseError, match="ambiguous"):
        parse_receipt_text(
            "测试店\n苹果 3.50 2 7.00\n"
            "温馨提示 数量单价小计以店内公示为准\n合计 7.00")


def test_spaced_quantity_and_unit_still_parse():
    # Synthetic OCR spacing variant of `鸡蛋1盒12.80`.
    parsed = parse_receipt_text(
        "测试店\n鸡蛋 1 盒 12.80\n合计 12.80")
    assert parsed["lines"][0]["raw_name"] == "鸡蛋"
    assert parsed["lines"][0]["quantity"] == 1
    assert parsed["lines"][0]["unit"] == "盒"


def test_tax_inclusive_invoice_total_wins_over_untaxed_subtotal():
    # Synthetic e-invoice regression case: 合计金额 is pre-tax while
    # 价税合计 is the amount actually chargeable.
    parsed = parse_receipt_text(
        "测试店\n办公用品 10.00\n合计金额 10.00\n价税合计(小写) 11.30")
    assert parsed["total_amount"] == 11.30


def test_split_decimal_ocr_fragments_rejoin_before_parsing():
    # Synthetic OCR fragmentation regression: `0 .80` must not become a
    # machine-read zero total; it is 0.80.
    parsed = parse_receipt_text(
        "测试店\n青菜 1斤 0 .80\n合计 0 .80")
    assert parsed["total_amount"] == 0.80
    assert parsed["lines"][0]["price"] == 0.80

    parsed = parse_receipt_text(
        "测试店\n青菜 1斤 12. 80\n合计12. 80")
    assert parsed["total_amount"] == 12.80
    assert parsed["lines"][0]["price"] == 12.80
