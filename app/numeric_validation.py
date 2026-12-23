"""Shared Decimal validation for database numeric columns."""

from decimal import Decimal, InvalidOperation

NUMERIC_10_2_MAX = Decimal("99999999.99")


def fits_numeric_10_2(value: Decimal) -> bool:
    """Whether a decimal fits Numeric(10, 2) without silent rounding."""
    if not value.is_finite():
        return False
    try:
        quantized = value.quantize(Decimal("0.01"))
    except InvalidOperation:
        return False
    return value == quantized and abs(value) <= NUMERIC_10_2_MAX
