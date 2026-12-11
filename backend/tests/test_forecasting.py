"""Tests for causal features, ensemble forecasting, conformal calibration, and live promo rollout."""

import math
import numpy as np

from app.data import generate_synthetic_dataset
from app.forecasting import (
    build_feature_frame,
    compute_forecast_diagnostics,
    forecast_future_horizon,
    run_forecasting_pipeline,
)


def test_causal_features_no_future_leakage():
    ds = generate_synthetic_dataset(num_stores=2, num_skus=2, num_days=90, seed=3)
    sales_mod = ds.sales_df.copy()
    feat_orig, _, _ = build_feature_frame(sales_mod, ds.stores_df, ds.skus_df)

    last_dt = sales_mod["date"].max()
    sales_mod.loc[sales_mod["date"] == last_dt, "sales"] = 99999
    feat_pert, _, _ = build_feature_frame(sales_mod, ds.stores_df, ds.skus_df)

    prev_mask = feat_orig["date"] < last_dt
    np.testing.assert_allclose(
        feat_orig.loc[prev_mask, "lag_1"].to_numpy(),
        feat_pert.loc[prev_mask, "lag_1"].to_numpy(),
    )
    np.testing.assert_allclose(
        feat_orig.loc[prev_mask, "roll_mean_7"].to_numpy(),
        feat_pert.loc[prev_mask, "roll_mean_7"].to_numpy(),
    )


def test_forecasting_pipeline_ensemble_conformal_and_promo_rollout():
    ds = generate_synthetic_dataset(num_stores=3, num_skus=4, num_days=180, seed=42)
    fc = run_forecasting_pipeline(ds, horizon_days=14, backtest_days=21)

    assert len(fc.model_metrics) == 4
    by_id = {m["model_id"]: m for m in fc.model_metrics}
    assert set(by_id.keys()) == {"ensemble", "hist_gbt", "ridge", "seasonal_naive"}

    for m in fc.model_metrics:
        assert math.isfinite(m["wape"]) and m["wape"] >= 0
        assert math.isfinite(m["mae"]) and m["mae"] >= 0
        assert math.isfinite(m["rmse"]) and m["rmse"] >= 0

    assert by_id["ensemble"]["wape"] <= by_id["seasonal_naive"]["wape"]
    assert 0.0 <= fc.ensemble_weight <= 1.0

    # Quantile ordering and non-negativity
    assert len(fc.future_df) == 3 * 4 * 14
    assert (fc.future_df["p10"] >= 0).all()
    assert (fc.future_df["p10"] <= fc.future_df["p50"]).all()
    assert (fc.future_df["p50"] <= fc.future_df["p90"]).all()
    assert (fc.backtest_df["p10"] <= fc.backtest_df["p50"]).all()
    assert (fc.backtest_df["p50"] <= fc.backtest_df["p90"]).all()

    # Live horizon extension (45d) & promo lift check
    base_45 = forecast_future_horizon(fc, horizon_days=45)
    promo_45 = forecast_future_horizon(
        fc, horizon_days=45, promo_start_day=5, promo_days=6, promo_discount_pct=0.25
    )
    assert len(base_45) == 3 * 4 * 45
    assert promo_45["point"].sum() > base_45["point"].sum()

    # Diagnostics & series accuracy
    diag = compute_forecast_diagnostics(fc.history_df)
    assert len(diag["weekly_seasonality"]) == 7
    assert len(fc.series_accuracy) == 3 * 4
