"""Causal feature engineering for multi-store daily demand forecasting."""

from __future__ import annotations

import numpy as np
import pandas as pd

CATEGORICAL_COLS = ["store_idx", "sku_idx", "category_idx"]

NUMERIC_COLS = [
    "dow",
    "dom",
    "month",
    "is_weekend",
    "sin_dow",
    "cos_dow",
    "sin_doy",
    "cos_doy",
    "promo",
    "discount_pct",
    "lag_1",
    "lag_7",
    "lag_14",
    "lag_28",
    "roll_mean_7",
    "roll_std_7",
    "roll_mean_28",
    "roll_std_28",
    "ewm_14",
]

FEATURE_COLS = CATEGORICAL_COLS + NUMERIC_COLS


def add_calendar_features(df: pd.DataFrame) -> pd.DataFrame:
    """Attach calendar and harmonic seasonality features from `date`."""
    dt = pd.to_datetime(df["date"])
    dow = dt.dt.day_of_week.astype(int)
    doy = dt.dt.day_of_year.astype(float)

    out = df.copy()
    out["dow"] = dow
    out["dom"] = dt.dt.day.astype(int)
    out["month"] = dt.dt.month.astype(int)
    out["is_weekend"] = (dow >= 5).astype(int)
    out["sin_dow"] = np.sin(2.0 * np.pi * dow / 7.0)
    out["cos_dow"] = np.cos(2.0 * np.pi * dow / 7.0)
    out["sin_doy"] = np.sin(2.0 * np.pi * doy / 365.25)
    out["cos_doy"] = np.cos(2.0 * np.pi * doy / 365.25)
    return out


def build_feature_frame(
    sales_df: pd.DataFrame,
    stores_df: pd.DataFrame,
    skus_df: pd.DataFrame,
) -> tuple[pd.DataFrame, list[str], list[str]]:
    """Build strictly causal lag, rolling, calendar, and categorical features."""
    df = sales_df.copy()
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values(["store_id", "sku_id", "date"]).reset_index(drop=True)

    # Stable categorical indices
    store_ids = sorted(stores_df["store_id"].astype(str).unique().tolist())
    sku_ids = sorted(skus_df["sku_id"].astype(str).unique().tolist())
    categories = sorted(skus_df["category"].astype(str).unique().tolist())

    store_map = {s: i for i, s in enumerate(store_ids)}
    sku_map = {k: i for i, k in enumerate(sku_ids)}
    cat_map = {c: i for i, c in enumerate(categories)}

    sku_to_cat = dict(
        zip(skus_df["sku_id"].astype(str), skus_df["category"].astype(str))
    )

    df["store_idx"] = df["store_id"].astype(str).map(store_map).fillna(0).astype(int)
    df["sku_idx"] = df["sku_id"].astype(str).map(sku_map).fillna(0).astype(int)
    df["category_idx"] = (
        df["sku_id"]
        .astype(str)
        .map(sku_to_cat)
        .map(cat_map)
        .fillna(0)
        .astype(int)
    )

    df = add_calendar_features(df)

    # Strictly causal per-(store_id, sku_id) lags and rolling statistics
    grp = df.groupby(["store_id", "sku_id"], sort=False)["sales"]
    shifted = grp.shift(1)

    df["lag_1"] = shifted
    df["lag_7"] = grp.shift(7)
    df["lag_14"] = grp.shift(14)
    df["lag_28"] = grp.shift(28)

    # Rolling stats over shifted series so day t only sees <= t-1
    shifted_df = df[["store_id", "sku_id"]].copy()
    shifted_df["_s1"] = shifted
    s_grp = shifted_df.groupby(["store_id", "sku_id"], sort=False)["_s1"]

    df["roll_mean_7"] = s_grp.transform(
        lambda x: x.rolling(7, min_periods=1).mean()
    )
    df["roll_std_7"] = s_grp.transform(
        lambda x: x.rolling(7, min_periods=2).std(ddof=0)
    ).fillna(0.0)
    df["roll_mean_28"] = s_grp.transform(
        lambda x: x.rolling(28, min_periods=1).mean()
    )
    df["roll_std_28"] = s_grp.transform(
        lambda x: x.rolling(28, min_periods=2).std(ddof=0)
    ).fillna(0.0)
    df["ewm_14"] = s_grp.transform(
        lambda x: x.ewm(span=14, min_periods=1).mean()
    )

    # Fill early missing lags cleanly using causal roll_mean_28 or 0.0
    fallback = df["roll_mean_28"].fillna(0.0)
    for lag_col in ["lag_1", "lag_7", "lag_14", "lag_28"]:
        df[lag_col] = df[lag_col].fillna(fallback)
    for col in ["roll_mean_7", "roll_mean_28", "ewm_14"]:
        df[col] = df[col].fillna(0.0)

    return df, CATEGORICAL_COLS, NUMERIC_COLS
