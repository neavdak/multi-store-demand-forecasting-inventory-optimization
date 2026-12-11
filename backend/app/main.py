"""FastAPI application entrypoint for Multi-Store Demand Forecasting & Inventory Optimization."""

from __future__ import annotations

from contextlib import asynccontextmanager
import pandas as pd
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from app.data import (
    generate_csv_template_bytes,
    generate_synthetic_dataset,
    load_from_csv_bytes,
)
from app.forecasting.engine import (
    _compute_metrics,
    compute_forecast_diagnostics,
    forecast_future_horizon,
)
from app.optimization import (
    SimulationParams,
    optimize_po_budget,
    run_what_if_simulation,
    solve_rebalancing_lp,
)
from app.schemas import (
    BudgetOptimizeRequest,
    DatasetSummary,
    FilterOption,
    ForecastResponse,
    GenerateDataRequest,
    HealthResponse,
    InventoryResponse,
    OverviewResponse,
    RebalancingRequest,
    RebalancingResponse,
    SimulationRequest,
)
from app.state import app_state
from app.utils import safe_float


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if app_state.dataset is None:
        app_state.initialize_default()
    yield


app = FastAPI(
    title="Multi-Store Demand Forecasting & Inventory Optimization API",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _ensure_ready() -> None:
    if (
        app_state.dataset is None
        or app_state.forecast is None
        or app_state.policies is None
        or app_state.rebalancing is None
        or app_state.dataset_summary is None
    ):
        app_state.initialize_default()


@app.get("/api/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    _ensure_ready()
    return HealthResponse(
        status="ok",
        dataset_loaded=True,
        num_series=len(app_state.policies.policies),
        best_model=app_state.forecast.best_model,
    )


@app.get("/api/overview", response_model=OverviewResponse)
def get_overview() -> OverviewResponse:
    _ensure_ready()
    ds = app_state.dataset
    fc = app_state.forecast
    pol = app_state.policies
    reb = app_state.rebalancing

    top_risks = sorted(
        [p for p in pol.policies if p["status"] == "STOCKOUT_RISK"],
        key=lambda p: (p["days_of_cover"], -p["annual_stockout_cost"]),
    )[:10]

    k = pol.kpis
    cost_comparison = [
        {
            "category": "Holding Cost",
            "naive": k["naive_annual_holding_cost"],
            "optimized": k["total_annual_holding_cost"],
        },
        {
            "category": "Ordering Cost",
            "naive": k["naive_annual_ordering_cost"],
            "optimized": k["total_annual_ordering_cost"],
        },
        {
            "category": "Stockout Cost",
            "naive": k["naive_annual_stockout_cost"],
            "optimized": k["total_annual_stockout_cost"],
        },
    ]

    stores = [
        FilterOption(
            id=str(r["store_id"]),
            name=str(r["store_name"]),
            meta=str(r["region"]),
        )
        for _, r in ds.stores_df.iterrows()
    ]
    skus = [
        FilterOption(
            id=str(r["sku_id"]),
            name=str(r["sku_name"]),
            meta=str(r["category"]),
        )
        for _, r in ds.skus_df.iterrows()
    ]

    best_m = next(
        (m for m in fc.model_metrics if m["model_id"] == fc.best_model),
        fc.model_metrics[0],
    )
    overview_kpis = {
        **k,
        "best_model_name": best_m["model_name"],
        "best_model_wape": best_m["wape"],
        "coverage_80": best_m["coverage_80"],
        "rebalancing_net_savings": reb.kpis["net_savings"],
    }

    return OverviewResponse(
        kpis=overview_kpis,
        rebalancing_summary=reb.kpis,
        rebalancing_applied=app_state.rebalancing_applied,
        heatmap=pol.heatmap,
        top_stockout_risks=top_risks,
        cost_comparison=cost_comparison,
        model_benchmark=fc.model_metrics,
        insights=app_state.insights,
        stores=stores,
        skus=skus,
        dataset_summary=app_state.dataset_summary,
    )


@app.get("/api/forecast", response_model=ForecastResponse)
def get_forecast(
    store_id: str = Query(default="ALL"),
    sku_id: str = Query(default="ALL"),
    horizon_days: int = Query(default=28, ge=7, le=60),
    promo_start_day: int | None = Query(default=None, ge=1, le=60),
    promo_days: int = Query(default=0, ge=0, le=30),
    promo_discount_pct: float = Query(default=0.0, ge=0.0, le=0.75),
) -> ForecastResponse:
    _ensure_ready()
    fc = app_state.forecast

    def _filter_df(df: pd.DataFrame) -> pd.DataFrame:
        out = df
        if store_id != "ALL":
            out = out[out["store_id"] == store_id]
        if sku_id != "ALL":
            out = out[out["sku_id"] == sku_id]
        return out

    hist_sub = _filter_df(fc.history_df)
    bt_sub = _filter_df(fc.backtest_df)

    fut_raw = forecast_future_horizon(
        fc,
        horizon_days=horizon_days,
        promo_start_day=promo_start_day,
        promo_days=promo_days,
        promo_discount_pct=promo_discount_pct,
        store_id=store_id,
        sku_id=sku_id,
    )
    fut_sub = _filter_df(fut_raw)

    if hist_sub.empty and fut_sub.empty:
        raise HTTPException(
            status_code=404,
            detail=f"No forecast series found for store_id={store_id}, sku_id={sku_id}.",
        )

    hist_agg = (
        hist_sub.groupby("date", as_index=False)
        .agg(actual=("sales", "sum"), promo=("promo", "max"))
        .sort_values("date")
    )
    bt_agg = (
        bt_sub.groupby("date", as_index=False)
        .agg(
            actual=("sales", "sum"),
            pred_seasonal_naive=("pred_seasonal_naive", "sum"),
            pred_ridge=("pred_ridge", "sum"),
            pred_hist_gbt=("pred_hist_gbt", "sum"),
            pred_ensemble=("pred_ensemble", "sum"),
            p10=("p10", "sum"),
            p50=("p50", "sum"),
            p90=("p90", "sum"),
        )
        .sort_values("date")
    )
    fut_agg = (
        fut_sub.groupby("date", as_index=False)
        .agg(
            point=("point", "sum"),
            p10=("p10", "sum"),
            p50=("p50", "sum"),
            p90=("p90", "sum"),
            promo=("promo", "max") if "promo" in fut_sub.columns else ("point", "count"),
        )
        .sort_values("date")
    )

    bt_map = {pd.Timestamp(r["date"]): r for _, r in bt_agg.iterrows()}
    series: list[dict] = []

    hist_tail = hist_agg.tail(65)
    for _, row in hist_tail.iterrows():
        dt = pd.Timestamp(row["date"])
        bt = bt_map.get(dt)
        p10 = safe_float(bt["p10"], 2) if bt is not None else None
        p90 = safe_float(bt["p90"], 2) if bt is not None else None
        ci_w = (
            safe_float(max(0.0, p90 - p10), 2)
            if (p10 is not None and p90 is not None)
            else None
        )
        series.append(
            {
                "date": dt.strftime("%Y-%m-%d"),
                "phase": "backtest" if bt is not None else "history",
                "actual": safe_float(row["actual"], 1),
                "promo": int(row["promo"]),
                "pred_seasonal_naive": safe_float(bt["pred_seasonal_naive"], 2)
                if bt is not None
                else None,
                "pred_ridge": safe_float(bt["pred_ridge"], 2)
                if bt is not None
                else None,
                "pred_hist_gbt": safe_float(bt["pred_hist_gbt"], 2)
                if bt is not None
                else None,
                "pred_ensemble": safe_float(bt["pred_ensemble"], 2)
                if bt is not None
                else None,
                "forecast": None,
                "p10": p10,
                "p50": safe_float(bt["p50"], 2) if bt is not None else None,
                "p90": p90,
                "ci_width": ci_w,
            }
        )

    for _, row in fut_agg.iterrows():
        dt = pd.Timestamp(row["date"])
        p10 = safe_float(row["p10"], 2)
        p50 = safe_float(row["p50"], 2)
        p90 = safe_float(row["p90"], 2)
        in_promo = int(row["promo"]) if "promo" in fut_sub.columns else 0
        series.append(
            {
                "date": dt.strftime("%Y-%m-%d"),
                "phase": "forecast",
                "actual": None,
                "promo": in_promo,
                "pred_seasonal_naive": None,
                "pred_ridge": None,
                "pred_hist_gbt": None,
                "pred_ensemble": None,
                "forecast": safe_float(row["point"], 2),
                "p10": p10,
                "p50": p50,
                "p90": p90,
                "ci_width": safe_float(max(0.0, p90 - p10), 2),
            }
        )

    if store_id == "ALL" and sku_id == "ALL":
        metrics = fc.model_metrics
    else:
        y_t = bt_sub["sales"].to_numpy(dtype=float)
        m_ens = _compute_metrics(
            y_t,
            bt_sub["pred_ensemble"].to_numpy(dtype=float),
            p10=bt_sub["p10"].to_numpy(dtype=float),
            p90=bt_sub["p90"].to_numpy(dtype=float),
            p50=bt_sub["p50"].to_numpy(dtype=float),
        )
        m_hgb = _compute_metrics(
            y_t,
            bt_sub["pred_hist_gbt"].to_numpy(dtype=float),
            p10=bt_sub["p10"].to_numpy(dtype=float),
            p90=bt_sub["p90"].to_numpy(dtype=float),
            p50=bt_sub["p50"].to_numpy(dtype=float),
        )
        m_ridge = _compute_metrics(y_t, bt_sub["pred_ridge"].to_numpy(dtype=float))
        m_naive = _compute_metrics(
            y_t, bt_sub["pred_seasonal_naive"].to_numpy(dtype=float)
        )
        metrics = [
            {
                "model_name": f"Ensemble ({int(round(fc.ensemble_weight * 100))}% GBT + {int(round((1 - fc.ensemble_weight) * 100))}% Ridge)",
                "model_id": "ensemble",
                **m_ens,
            },
            {"model_name": "HistGBT (ML)", "model_id": "hist_gbt", **m_hgb},
            {"model_name": "Ridge Regression", "model_id": "ridge", **m_ridge},
            {"model_name": "Seasonal Naive (7d)", "model_id": "seasonal_naive", **m_naive},
        ]

    diag = compute_forecast_diagnostics(fc.history_df, store_id=store_id, sku_id=sku_id)

    return ForecastResponse(
        store_id=store_id,
        sku_id=sku_id,
        best_model=fc.best_model,
        horizon_days=horizon_days,
        backtest_days=fc.backtest_days,
        ensemble_weight=fc.ensemble_weight,
        conformal_delta=fc.conformal_delta,
        series=series,
        model_metrics=metrics,
        feature_importances=fc.feature_importances,
        weekly_seasonality=diag["weekly_seasonality"],
        promo_lift_pct=diag["promo_lift_pct"],
        anomalies=diag["anomalies"],
        series_accuracy=fc.series_accuracy[:10],
    )


@app.get("/api/inventory", response_model=InventoryResponse)
def get_inventory(
    store_id: str = Query(default="ALL"),
    sku_id: str = Query(default="ALL"),
    abc_xyz: str = Query(default="ALL"),
    status: str = Query(default="ALL"),
) -> InventoryResponse:
    _ensure_ready()
    pol = app_state.policies
    filtered = [
        p
        for p in pol.policies
        if (store_id == "ALL" or p["store_id"] == store_id)
        and (sku_id == "ALL" or p["sku_id"] == sku_id)
        and (abc_xyz == "ALL" or p["abc_xyz"] == abc_xyz)
        and (status == "ALL" or p["status"] == status)
    ]
    return InventoryResponse(
        kpis=pol.kpis,
        abc_xyz_matrix=pol.abc_xyz_matrix,
        policies=filtered,
    )


@app.post("/api/inventory/budget-optimize")
def post_budget_optimize(req: BudgetOptimizeRequest) -> dict:
    _ensure_ready()
    return optimize_po_budget(app_state.policies.policies, max_budget=req.max_budget)


@app.post("/api/rebalancing/solve", response_model=RebalancingResponse)
def post_rebalancing_solve(req: RebalancingRequest) -> RebalancingResponse:
    _ensure_ready()
    app_state.last_rebalancing_params = req.model_dump()
    reb = solve_rebalancing_lp(
        app_state.dataset,
        app_state.policies,
        transfer_base_cost=req.transfer_base_cost,
        transfer_per_km_cost=req.transfer_per_km_cost,
        warehouse_ship_cost=req.warehouse_ship_cost,
        min_donor_cover_days=req.min_donor_cover_days,
        max_transfer_units=req.max_transfer_units,
    )
    app_state.rebalancing = reb
    return RebalancingResponse(
        kpis=reb.kpis,
        routes=reb.routes,
        store_comparison=reb.store_comparison,
        nodes=reb.nodes,
        warehouse_stock=app_state.dataset.warehouse_stock,
        rebalancing_applied=app_state.rebalancing_applied,
    )


@app.post("/api/rebalancing/apply", response_model=RebalancingResponse)
def post_rebalancing_apply() -> RebalancingResponse:
    _ensure_ready()
    reb = app_state.apply_rebalancing()
    return RebalancingResponse(
        kpis=reb.kpis,
        routes=reb.routes,
        store_comparison=reb.store_comparison,
        nodes=reb.nodes,
        warehouse_stock=app_state.dataset.warehouse_stock,
        rebalancing_applied=app_state.rebalancing_applied,
    )


@app.post("/api/rebalancing/reset", response_model=RebalancingResponse)
def post_rebalancing_reset() -> RebalancingResponse:
    _ensure_ready()
    reb = app_state.reset_inventory()
    return RebalancingResponse(
        kpis=reb.kpis,
        routes=reb.routes,
        store_comparison=reb.store_comparison,
        nodes=reb.nodes,
        warehouse_stock=app_state.dataset.warehouse_stock,
        rebalancing_applied=app_state.rebalancing_applied,
    )


@app.post("/api/simulate")
def post_simulate(req: SimulationRequest) -> dict:
    _ensure_ready()
    params = SimulationParams(
        store_id=req.store_id,
        sku_id=req.sku_id,
        service_level=req.service_level,
        lead_time_multiplier=req.lead_time_multiplier,
        lead_time_std_days=req.lead_time_std_days,
        demand_shock_pct=req.demand_shock_pct,
        promo_uplift_pct=req.promo_uplift_pct,
        holding_cost_rate=req.holding_cost_rate,
        stockout_cost_multiplier=req.stockout_cost_multiplier,
        ordering_cost=req.ordering_cost,
        horizon_days=req.horizon_days,
        random_seed=req.random_seed,
        n_replications=req.n_replications,
    )
    return run_what_if_simulation(
        app_state.dataset,
        app_state.forecast,
        app_state.policies,
        params,
    )


@app.post("/api/data/generate", response_model=DatasetSummary)
def post_generate_data(req: GenerateDataRequest) -> DatasetSummary:
    ds = generate_synthetic_dataset(
        num_stores=req.num_stores,
        num_skus=req.num_skus,
        num_days=req.num_days,
        seed=req.seed,
    )
    app_state.load_dataset(ds)
    return app_state.dataset_summary


@app.post("/api/data/upload", response_model=DatasetSummary)
async def post_upload_csv(file: UploadFile = File(...)) -> DatasetSummary:
    content = await file.read()
    try:
        ds, _warnings = load_from_csv_bytes(
            content, filename=file.filename or "upload.csv"
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    app_state.load_dataset(ds)
    return app_state.dataset_summary


@app.get("/api/data/template")
def get_data_template() -> Response:
    _ensure_ready()
    csv_bytes = generate_csv_template_bytes(app_state.dataset)
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={
            "Content-Disposition": 'attachment; filename="retail_data_template.csv"'
        },
    )


@app.get("/api/data/summary", response_model=DatasetSummary)
def get_data_summary() -> DatasetSummary:
    _ensure_ready()
    return app_state.dataset_summary


@app.get("/api/report/markdown")
def get_markdown_report() -> Response:
    _ensure_ready()
    s = app_state.dataset_summary
    k = app_state.policies.kpis
    fc = app_state.forecast
    reb = app_state.rebalancing
    insights = app_state.insights

    lines = [
        "# OptiStock AI — Executive Supply Chain Operations Brief",
        "",
        f"- **Dataset**: `{s.source}` ({s.num_stores} stores × {s.num_skus} SKUs, {s.num_days} days: `{s.date_start}` to `{s.date_end}`)",
        f"- **Portfolio Inventory Value**: ${k['total_inventory_value']:,.2f}",
        f"- **Stockout Risk Nodes**: {k['stockout_risk_count']} / {k['total_series']}",
        f"- **Expected Avg Fill Rate**: {k['avg_fill_rate_pct']}%",
        f"- **Annual Policy Savings vs. 14d Naive**: ${k['annual_savings_vs_naive']:,.2f}",
        f"- **LP Rebalancing Net Savings**: ${reb.kpis['net_savings']:,.2f} ({reb.kpis['total_routes']} routes, {reb.kpis['total_units_moved']:,} units)",
        f"- **LP Rebalancing Applied Live**: {'Yes' if app_state.rebalancing_applied else 'No'}",
        "",
        "## Executive Insights",
    ]
    for ins in insights:
        lines.append(f"- **[{ins['severity'].upper()}] {ins['title']}** ({ins['impact_label']}): {ins['detail']}")

    lines.extend(["", "## Demand Forecasting Benchmark", "", "| Model | WAPE % | MAE | RMSE | 80% Coverage |", "|---|---:|---:|---:|---:|"])
    for m in fc.model_metrics:
        cov = f"{m['coverage_80']}%" if m["coverage_80"] is not None else "—"
        lines.append(f"| {m['model_name']} | {m['wape']}% | {m['mae']} | {m['rmse']} | {cov} |")

    top_risks = sorted(
        [p for p in app_state.policies.policies if p["status"] == "STOCKOUT_RISK"],
        key=lambda p: p["days_of_cover"],
    )[:10]
    if top_risks:
        lines.extend(["", "## Priority Replenishment Alerts", "", "| Store | SKU | On Hand | ROP | Cover | Rec. Order |", "|---|---|---:|---:|---:|---:|"])
        for r in top_risks:
            lines.append(f"| {r['store_name']} | {r['sku_name']} | {r['on_hand']} | {r['rop']} | {r['days_of_cover']}d | +{r['recommended_order_qty']} |")

    md = "\n".join(lines) + "\n"
    return Response(
        content=md.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="optistock_executive_brief.md"'
        },
    )
