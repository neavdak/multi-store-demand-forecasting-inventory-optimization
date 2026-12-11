"""Shared numeric safety and formatting helpers."""

import math
from typing import Any


def safe_float(value: Any, digits: int = 4, default: float = 0.0) -> float:
    """Convert any numeric value to a JSON-safe finite float rounded to `digits`."""
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    if math.isnan(num) or math.isinf(num):
        return default
    return round(num, digits)


def safe_int(value: Any, default: int = 0) -> int:
    """Convert numeric value to int safely."""
    try:
        num = float(value)
    except (TypeError, ValueError):
        return default
    if math.isnan(num) or math.isinf(num):
        return default
    return int(round(num))
