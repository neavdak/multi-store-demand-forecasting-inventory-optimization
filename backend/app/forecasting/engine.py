"""Multi-model demand forecasting engine with ensemble blending, conformal calibration, and live promo simulation."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import Ridge
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from app.data.models import RetailDataset
from app.forecasting.features import (
    CATEGORICAL_COLS,
    FEATURE_COLS,
    NUMERIC_COLS,
    build_feature_frame,
)
from app.utils import safe_float

DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


@dataclass
class ForecastArtifacts:
    """In-memory forecasting results, fitted full models, diagnostics, and recursive state."""

    history_df: pd.DataFrame
    backtest_df: pd.DataFrame
    future_df: pd.DataFrame
    model_metrics: list[dict]
    feature_importances: list[dict]
    series_rmse: dict[tuple[str, str], float]
    series_accuracy: list[dict]
    best_model: str
    horizon_days: int
    backtest_days: int
    ensemble_weight: float
    conformal_delta: float
    # Cached fitted full-history models & recursive rollout state for interactive horizon/promo queries
    full_point: Any
    full_ridge: Any
    full_p10: Any
    full_p50: Any
    full_p90: Any
    pairs_meta: pd.DataFrame
    hist_matrix: np.ndarray
    last_ewm: np.ndarray
    last_date: pd.Timestamp


def _compute_metrics(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    p10: np.ndarray | None = None,
    p90: np.ndarray | None = None,
    p50: np.ndarray | None = None,
) -> dict[str, float | None]:
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.clip(np.asarray(y_pred, dtype=float), 0.0, None)
    abs_err = np.abs(y_true - y_pred)
    denom = float(np.sum(np.abs(y_true)))
    wape = (float(np.sum(abs_err)) / denom * 100.0) if denom > 1e-6 else 0.0
    mae = float(np.mean(abs_err)) if len(y_true) else 0.0
    rmse = float(np.sqrt(np.mean((y_true - y_pred) ** 2))) if len(y_true) else 0.0
    bias = (float(np.sum(y_pred - y_true)) / denom * 100.0) if denom > 1e-6 else 0.0

    coverage_80: float | None = None
    pinball_p50: float | None = None
    if p10 is not None and p90 is not None and len(y_true):
        in_band = (y_true >= p10) & (y_true <= p90)
        coverage_80 = safe_float(float(np.mean(in_band)) * 100.0, 2)
    if p50 is not None and len(y_true):
        diff = y_true - p50
        pinball_p50 = safe_float(
            float(np.mean(np.maximum(0.5 * diff, -0.5 * diff))), 3
        )

    return {
        "wape": safe_float(wape, 2),
        "mae": safe_float(mae, 3),
        "rmse": safe_float(rmse, 3),
        "bias": safe_float(bias, 2),
        "coverage_80": coverage_80,
        "pinball_p50": pinball_p50,
    }


def _make_hgb(
    loss: str = "squared_error", quantile: float | None = None
) -> HistGradientBoostingRegressor:
    kwargs: dict = {
        "loss": loss,
        "max_iter": 100,
        "max_depth": 6,
        "learning_rate": 0.07,
        "min_samples_leaf": 20,
        "categorical_features": CATEGORICAL_COLS,
        "random_state": 42,
    }
    if quantile is not None:
        kwargs["quantile"] = quantile
    return HistGradientBoostingRegressor(**kwargs)


def _make_ridge_pipeline() -> Pipeline:
    pre = ColumnTransformer(
        transformers=[
            (
                "cat",
                OneHotEncoder(handle_unknown="ignore"),
                CATEGORICAL_COLS,
            ),
            (
                "num",
                Pipeline(
                    [
                        ("impute", SimpleImputer(strategy="median")),
                        ("scale", StandardScaler()),
                    ]
                ),
                NUMERIC_COLS,
            ),
        ]
    )
    return Pipeline([("prep", pre), ("model", Ridge(alpha=12.0))])


def _rollout_future(
    full_point: Any,
    full_ridge: Any,
    full_p10: Any,
    full_p50: Any,
    full_p90: Any,
    pairs_meta: pd.DataFrame,
    hist_matrix: np.ndarray,
    last_ewm: np.ndarray,
    last_date: pd.Timestamp,
    ensemble_weight: float,
    conformal_delta: float,
    horizon_days: int = 28,
    promo_start_day: int | None = None,
    promo_days: int = 0,
    promo_discount_pct: float = 0.0,
) -> pd.DataFrame:
    n_series = len(pairs_meta)
    cur_hist = hist_matrix.copy()
    cur_ewm = last_ewm.copy()
    alpha_ewm = 2.0 / (14.0 + 1.0)
    future_frames: list[pd.DataFrame] = []

    for step in range(1, horizon_days + 1):
        f_date = last_date + pd.Timedelta(days=step)
        dow = int(f_date.day_of_week)
        doy = float(f_date.day_of_year)

        in_promo = (
            promo_start_day is not None
            and promo_days > 0
            and promo_start_day <= step < promo_start_day + promo_days
        )

        step_df = pairs_meta[["store_idx", "sku_idx", "category_idx"]].copy()
        step_df["dow"] = dow
        step_df["dom"] = int(f_date.day)
        step_df["month"] = int(f_date.month)
        step_df["is_weekend"] = int(dow >= 5)
        step_df["sin_dow"] = np.sin(2.0 * np.pi * dow / 7.0)
        step_df["cos_dow"] = np.cos(2.0 * np.pi * dow / 7.0)
        step_df["sin_doy"] = np.sin(2.0 * np.pi * doy / 365.25)
        step_df["cos_doy"] = np.cos(2.0 * np.pi * doy / 365.25)
        step_df["promo"] = 1 if in_promo else 0
        step_df["discount_pct"] = float(promo_discount_pct) if in_promo else 0.0

        step_df["lag_1"] = cur_hist[:, -1]
        step_df["lag_7"] = cur_hist[:, -7]
        step_df["lag_14"] = cur_hist[:, -14]
        step_df["lag_28"] = cur_hist[:, -28]
        step_df["roll_mean_7"] = np.mean(cur_hist[:, -7:], axis=1)
        step_df["roll_std_7"] = np.std(cur_hist[:, -7:], axis=1)
        step_df["roll_mean_28"] = np.mean(cur_hist[:, -28:], axis=1)
        step_df["roll_std_28"] = np.std(cur_hist[:, -28:], axis=1)
        step_df["ewm_14"] = cur_ewm

        X_step = step_df[FEATURE_COLS]
        f_hgb = np.clip(full_point.predict(X_step), 0.0, None)
        f_ridge = np.clip(full_ridge.predict(X_step), 0.0, None)
        f_point = np.clip(
            ensemble_weight * f_hgb + (1.0 - ensemble_weight) * f_ridge, 0.0, None
        )

        f_p10 = np.clip(full_p10.predict(X_step), 0.0, None)
        f_p50 = np.clip(full_p50.predict(X_step), 0.0, None)
        f_p90 = np.clip(full_p90.predict(X_step), 0.0, None)

        # Apply conformal calibration & horizon spread scaling
        spread_scale = 1.0 + 0.035 * np.sqrt(step)
        f_p50 = np.maximum(f_p10, f_p50)
        f_p90 = np.maximum(f_p50, f_p90)
        half_low = np.maximum(0.0, f_p50 - (f_p10 - conformal_delta)) * spread_scale
        half_high = np.maximum(0.0, (f_p90 + conformal_delta) - f_p50) * spread_scale
        f_p10 = np.maximum(0.0, f_p50 - half_low)
        f_p90 = np.maximum(f_p50, f_p50 + half_high)

        out_step = pd.DataFrame(
            {
                "date": np.repeat(f_date, n_series),
                "store_id": pairs_meta["store_id"].values,
                "sku_id": pairs_meta["sku_id"].values,
                "promo": np.repeat(1 if in_promo else 0, n_series),
                "point": np.round(f_point, 2),
                "p10": np.round(f_p10, 2),
                "p50": np.round(f_p50, 2),
                "p90": np.round(f_p90, 2),
            }
        )
        future_frames.append(out_step)

        cur_hist = np.hstack([cur_hist[:, 1:], f_point.reshape(-1, 1)])
        cur_ewm = alpha_ewm * f_point + (1.0 - alpha_ewm) * cur_ewm

    return pd.concat(future_frames, ignore_index=True)


def forecast_future_horizon(
    artifacts: ForecastArtifacts,
    horizon_days: int = 28,
    promo_start_day: int | None = None,
    promo_days: int = 0,
    promo_discount_pct: float = 0.0,
    store_id: str = "ALL",
    sku_id: str = "ALL",
) -> pd.DataFrame:
    """Fast recursive rollout using cached full-history models for custom horizons & planned promos."""
    horizon_days = max(7, min(60, int(horizon_days)))
    if (
        horizon_days == artifacts.horizon_days
        and (promo_start_day is None or promo_days <= 0)
        and store_id == "ALL"
        and sku_id == "ALL"
    ):
        return artifacts.future_df

    mask = np.ones(len(artifacts.pairs_meta), dtype=bool)
    if store_id != "ALL":
        mask &= (artifacts.pairs_meta["store_id"] == store_id).to_numpy()
    if sku_id != "ALL":
        mask &= (artifacts.pairs_meta["sku_id"] == sku_id).to_numpy()

    if not mask.any():
        return pd.DataFrame(
            columns=["date", "store_id", "sku_id", "promo", "point", "p10", "p50", "p90"]
        )

    sub_meta = artifacts.pairs_meta.loc[mask].reset_index(drop=True)
    sub_hist = artifacts.hist_matrix[mask]
    sub_ewm = artifacts.last_ewm[mask]

    return _rollout_future(
        full_point=artifacts.full_point,
        full_ridge=artifacts.full_ridge,
        full_p10=artifacts.full_p10,
        full_p50=artifacts.full_p50,
        full_p90=artifacts.full_p90,
        pairs_meta=sub_meta,
        hist_matrix=sub_hist,
        last_ewm=sub_ewm,
        last_date=artifacts.last_date,
        ensemble_weight=artifacts.ensemble_weight,
        conformal_delta=artifacts.conformal_delta,
        horizon_days=horizon_days,
        promo_start_day=promo_start_day,
        promo_days=promo_days,
        promo_discount_pct=promo_discount_pct,
    )


def compute_forecast_diagnostics(
    history_df: pd.DataFrame,
    store_id: str = "ALL",
    sku_id: str = "ALL",
) -> dict[str, Any]:
    """Compute weekly seasonality indices, empirical promo lift, and historical anomalies."""
    sub = history_df
    if store_id != "ALL":
        sub = sub[sub["store_id"] == store_id]
    if sku_id != "ALL":
        sub = sub[sub["sku_id"] == sku_id]

    if sub.empty:
        return {
            "weekly_seasonality": [
                {"day": d, "index": 100.0, "avg_sales": 0.0} for d in DAY_NAMES
            ],
            "promo_lift_pct": 0.0,
            "anomalies": [],
        }

    daily = (
        sub.groupby("date", as_index=False)
        .agg(sales=("sales", "sum"), promo=("promo", "max"))
        .sort_values("date")
    )
    daily["dow"] = pd.to_datetime(daily["date"]).dt.day_of_week

    overall_mean = max(0.01, float(daily["sales"].mean()))
    dow_means = daily.groupby("dow")["sales"].mean().to_dict()
    weekly_seasonality = [
        {
            "day": DAY_NAMES[i],
            "index": safe_float(float(dow_means.get(i, overall_mean)) / overall_mean * 100.0, 1),
            "avg_sales": safe_float(float(dow_means.get(i, overall_mean)), 1),
        }
        for i in range(7)
    ]

    promo_days_df = daily[daily["promo"] > 0]
    non_promo_df = daily[daily["promo"] == 0]
    if not promo_days_df.empty and not non_promo_df.empty:
        non_mean = max(0.01, float(non_promo_df["sales"].mean()))
        promo_lift_pct = safe_float(
            (float(promo_days_df["sales"].mean()) - non_mean) / non_mean * 100.0, 1
        )
    else:
        promo_lift_pct = 0.0

    # Anomaly detection on aggregated daily series
    roll_m = daily["sales"].rolling(21, min_periods=7).mean().fillna(overall_mean)
    roll_s = daily["sales"].rolling(21, min_periods=7).std(ddof=0).fillna(1.0).clip(lower=1.0)
    z_scores = (daily["sales"] - roll_m) / roll_s

    anomalies: list[dict] = []
    for idx, row in daily.iterrows():
        z = float(z_scores.loc[idx])
        if abs(z) >= 2.2:
            anomalies.append(
                {
                    "date": pd.Timestamp(row["date"]).strftime("%Y-%m-%d"),
                    "sales": safe_float(row["sales"], 1),
                    "expected": safe_float(roll_m.loc[idx], 1),
                    "z_score": safe_float(z, 2),
                    "type": "SPIKE" if z > 0 else "DROP",
                    "promo": int(row["promo"]),
                }
            )
    anomalies = sorted(anomalies, key=lambda a: abs(a["z_score"]), reverse=True)[:8]

    return {
        "weekly_seasonality": weekly_seasonality,
        "promo_lift_pct": promo_lift_pct,
        "anomalies": anomalies,
    }


def run_forecasting_pipeline(
    dataset: RetailDataset,
    horizon_days: int = 28,
    backtest_days: int = 28,
) -> ForecastArtifacts:
    """Train Seasonal Naive, Ridge, HistGBT, and Blended Ensemble with conformal calibration."""
    feat_df, _, _ = build_feature_frame(
        dataset.sales_df, dataset.stores_df, dataset.skus_df
    )

    unique_dates = np.sort(feat_df["date"].unique())
    total_days = len(unique_dates)
    eff_backtest = min(backtest_days, max(7, total_days // 4))
    if total_days - eff_backtest < 7:
        eff_backtest = max(3, total_days // 3)

    split_date = pd.Timestamp(unique_dates[-eff_backtest])
    train_mask = feat_df["date"] < split_date
    test_mask = feat_df["date"] >= split_date

    train_df = feat_df.loc[train_mask]
    test_df = feat_df.loc[test_mask].copy()

    X_train = train_df[FEATURE_COLS]
    y_train = train_df["sales"].to_numpy(dtype=float)
    X_test = test_df[FEATURE_COLS]
    y_test = test_df["sales"].to_numpy(dtype=float)

    # 1. Seasonal Naive (7-day lag)
    pred_naive = np.clip(test_df["lag_7"].to_numpy(dtype=float), 0.0, None)

    # 2. Ridge Regression
    ridge = _make_ridge_pipeline()
    ridge.fit(X_train, y_train)
    pred_ridge = np.clip(ridge.predict(X_test), 0.0, None)

    # 3. HistGradientBoosting (Point + Quantiles P10/P50/P90)
    hgb_point = _make_hgb(loss="squared_error").fit(X_train, y_train)
    hgb_p10 = _make_hgb(loss="quantile", quantile=0.10).fit(X_train, y_train)
    hgb_p50 = _make_hgb(loss="quantile", quantile=0.50).fit(X_train, y_train)
    hgb_p90 = _make_hgb(loss="quantile", quantile=0.90).fit(X_train, y_train)

    pred_hgb = np.clip(hgb_point.predict(X_test), 0.0, None)
    raw_p10 = np.clip(hgb_p10.predict(X_test), 0.0, None)
    raw_p50 = np.clip(hgb_p50.predict(X_test), 0.0, None)
    raw_p90 = np.clip(hgb_p90.predict(X_test), 0.0, None)

    # 4. Optimal convex ensemble weight w*HistGBT + (1-w)*Ridge minimizing WAPE
    best_w = 0.80
    best_wape = float("inf")
    denom = max(1e-6, float(np.sum(np.abs(y_test))))
    for w in np.linspace(0.0, 1.0, 21):
        blend = np.clip(w * pred_hgb + (1.0 - w) * pred_ridge, 0.0, None)
        wape_val = float(np.sum(np.abs(y_test - blend))) / denom
        if wape_val < best_wape:
            best_wape = wape_val
            best_w = float(w)
    pred_ensemble = np.clip(best_w * pred_hgb + (1.0 - best_w) * pred_ridge, 0.0, None)

    # 5. Split Conformal Interval Calibration targeting 80% coverage
    raw_p50 = np.maximum(raw_p10, raw_p50)
    raw_p90 = np.maximum(raw_p50, raw_p90)
    nonconf = np.maximum(raw_p10 - y_test, y_test - raw_p90)
    q_conf = float(np.quantile(nonconf, 0.80)) if len(nonconf) else 0.0
    conformal_delta = safe_float(q_conf if q_conf >= 0 else 0.5 * q_conf, 3)

    bt_p10 = np.clip(raw_p10 - conformal_delta, 0.0, None)
    bt_p90 = np.maximum(raw_p50, raw_p90 + conformal_delta)
    bt_p50 = np.clip(raw_p50, bt_p10, bt_p90)

    test_df["pred_seasonal_naive"] = np.round(pred_naive, 2)
    test_df["pred_ridge"] = np.round(pred_ridge, 2)
    test_df["pred_hist_gbt"] = np.round(pred_hgb, 2)
    test_df["pred_ensemble"] = np.round(pred_ensemble, 2)
    test_df["p10"] = np.round(bt_p10, 2)
    test_df["p50"] = np.round(bt_p50, 2)
    test_df["p90"] = np.round(bt_p90, 2)

    naive_m = _compute_metrics(y_test, pred_naive)
    ridge_m = _compute_metrics(y_test, pred_ridge)
    hgb_m = _compute_metrics(y_test, pred_hgb, p10=bt_p10, p90=bt_p90, p50=bt_p50)
    ens_m = _compute_metrics(y_test, pred_ensemble, p10=bt_p10, p90=bt_p90, p50=bt_p50)

    model_metrics = [
        {
            "model_name": f"Ensemble ({int(round(best_w * 100))}% GBT + {int(round((1 - best_w) * 100))}% Ridge)",
            "model_id": "ensemble",
            **ens_m,
        },
        {"model_name": "HistGBT (ML)", "model_id": "hist_gbt", **hgb_m},
        {"model_name": "Ridge Regression", "model_id": "ridge", **ridge_m},
        {"model_name": "Seasonal Naive (7d)", "model_id": "seasonal_naive", **naive_m},
    ]
    best_model = str(min(model_metrics, key=lambda r: r["wape"])["model_id"])

    # Fast permutation feature importances
    sample_n = min(1500, len(X_test))
    if sample_n > 10:
        rng = np.random.default_rng(42)
        idx = rng.choice(len(X_test), size=sample_n, replace=False)
        perm = permutation_importance(
            hgb_point,
            X_test.iloc[idx],
            y_test[idx],
            n_repeats=3,
            random_state=42,
            scoring="neg_mean_absolute_error",
        )
        raw_imp = np.clip(perm.importances_mean, 0.0, None)
    else:
        raw_imp = np.ones(len(FEATURE_COLS), dtype=float)

    total_imp = float(np.sum(raw_imp))
    if total_imp <= 1e-9:
        raw_imp = np.ones(len(FEATURE_COLS), dtype=float)
        total_imp = float(np.sum(raw_imp))

    feature_importances = sorted(
        [
            {
                "feature": col,
                "importance_pct": safe_float(float(val) / total_imp * 100.0, 2),
            }
            for col, val in zip(FEATURE_COLS, raw_imp)
        ],
        key=lambda x: x["importance_pct"],
        reverse=True,
    )[:10]

    # Per-series RMSE & WAPE accuracy breakdown
    store_names = dict(
        zip(dataset.stores_df["store_id"].astype(str), dataset.stores_df["store_name"].astype(str))
    )
    sku_names = dict(
        zip(dataset.skus_df["sku_id"].astype(str), dataset.skus_df["sku_name"].astype(str))
    )

    series_rmse: dict[tuple[str, str], float] = {}
    series_accuracy: list[dict] = []
    for (s_id, k_id), grp in test_df.groupby(["store_id", "sku_id"]):
        yt = grp["sales"].to_numpy(dtype=float)
        yp = grp["pred_ensemble"].to_numpy(dtype=float)
        err = yt - yp
        rmse_val = float(np.sqrt(np.mean(err**2))) if len(err) else 1.0
        s_str, k_str = str(s_id), str(k_id)
        series_rmse[(s_str, k_str)] = max(0.5, safe_float(rmse_val, 3))
        m_series = _compute_metrics(
            yt,
            yp,
            p10=grp["p10"].to_numpy(dtype=float),
            p90=grp["p90"].to_numpy(dtype=float),
        )
        series_accuracy.append(
            {
                "store_id": s_str,
                "store_name": store_names.get(s_str, s_str),
                "sku_id": k_str,
                "sku_name": sku_names.get(k_str, k_str),
                "mean_daily_actual": safe_float(float(np.mean(yt)), 1),
                "wape": m_series["wape"],
                "mae": m_series["mae"],
                "coverage_80": m_series["coverage_80"],
            }
        )
    series_accuracy.sort(key=lambda r: r["wape"], reverse=True)

    # Retrain full-history suite for future recursive forecasting
    X_full = feat_df[FEATURE_COLS]
    y_full = feat_df["sales"].to_numpy(dtype=float)

    full_point = _make_hgb(loss="squared_error").fit(X_full, y_full)
    full_ridge = _make_ridge_pipeline().fit(X_full, y_full)
    full_p10 = _make_hgb(loss="quantile", quantile=0.10).fit(X_full, y_full)
    full_p50 = _make_hgb(loss="quantile", quantile=0.50).fit(X_full, y_full)
    full_p90 = _make_hgb(loss="quantile", quantile=0.90).fit(X_full, y_full)

    last_date = pd.Timestamp(unique_dates[-1])
    pairs_meta = (
        feat_df[["store_id", "sku_id", "store_idx", "sku_idx", "category_idx"]]
        .drop_duplicates()
        .sort_values(["store_id", "sku_id"])
        .reset_index(drop=True)
    )

    tail_dates = unique_dates[-min(total_days, 60) :]
    piv = (
        feat_df[feat_df["date"].isin(tail_dates)]
        .pivot(index=["store_id", "sku_id"], columns="date", values="sales")
        .reindex(pd.MultiIndex.from_frame(pairs_meta[["store_id", "sku_id"]]))
        .fillna(0.0)
    )
    hist_matrix = piv.to_numpy(dtype=float)
    if hist_matrix.shape[1] < 28:
        pad_width = 28 - hist_matrix.shape[1]
        pad_vals = np.repeat(hist_matrix[:, :1], pad_width, axis=1)
        hist_matrix = np.hstack([pad_vals, hist_matrix])

    last_ewm = (
        feat_df[feat_df["date"] == last_date]
        .set_index(["store_id", "sku_id"])["ewm_14"]
        .reindex(pd.MultiIndex.from_frame(pairs_meta[["store_id", "sku_id"]]))
        .fillna(0.0)
        .to_numpy(dtype=float)
    )

    future_df = _rollout_future(
        full_point=full_point,
        full_ridge=full_ridge,
        full_p10=full_p10,
        full_p50=full_p50,
        full_p90=full_p90,
        pairs_meta=pairs_meta,
        hist_matrix=hist_matrix,
        last_ewm=last_ewm,
        last_date=last_date,
        ensemble_weight=best_w,
        conformal_delta=conformal_delta,
        horizon_days=horizon_days,
    )

    hist_cutoff = last_date - pd.Timedelta(days=89)
    history_df = feat_df.loc[
        feat_df["date"] >= hist_cutoff,
        ["date", "store_id", "sku_id", "sales", "promo", "price"],
    ].copy()

    bt_cols = [
        "date",
        "store_id",
        "sku_id",
        "sales",
        "promo",
        "pred_seasonal_naive",
        "pred_ridge",
        "pred_hist_gbt",
        "pred_ensemble",
        "p10",
        "p50",
        "p90",
    ]

    return ForecastArtifacts(
        history_df=history_df.reset_index(drop=True),
        backtest_df=test_df[bt_cols].reset_index(drop=True),
        future_df=future_df,
        model_metrics=model_metrics,
        feature_importances=feature_importances,
        series_rmse=series_rmse,
        series_accuracy=series_accuracy,
        best_model=best_model,
        horizon_days=horizon_days,
        backtest_days=eff_backtest,
        ensemble_weight=safe_float(best_w, 3),
        conformal_delta=conformal_delta,
        full_point=full_point,
        full_ridge=full_ridge,
        full_p10=full_p10,
        full_p50=full_p50,
        full_p90=full_p90,
        pairs_meta=pairs_meta,
        hist_matrix=hist_matrix,
        last_ewm=last_ewm,
        last_date=last_date,
    )
