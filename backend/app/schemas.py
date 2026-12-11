"""Pydantic v2 request and response schemas for the Control Tower API."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class RebalancingRequest(BaseModel):
    transfer_base_cost: float = Field(default=1.5, ge=0.0, le=50.0)
    transfer_per_km_cost: float = Field(default=0.03, ge=0.0, le=5.0)
    warehouse_ship_cost: float = Field(default=0.8, ge=0.0, le=25.0)
    min_donor_cover_days: float = Field(default=10.0, ge=0.0, le=60.0)
    max_transfer_units: int = Field(default=500, ge=10, le=10000)


class BudgetOptimizeRequest(BaseModel):
    max_budget: float | None = Field(default=None, ge=0.0, le=10_000_000.0)


class SimulationRequest(BaseModel):
    store_id: str = "ALL"
    sku_id: str = "ALL"
    service_level: float = Field(default=0.95, ge=0.50, le=0.999)
    lead_time_multiplier: float = Field(default=1.0, ge=0.25, le=5.0)
    lead_time_std_days: float | None = Field(default=None, ge=0.0, le=14.0)
    demand_shock_pct: float = Field(default=0.0, ge=-80.0, le=300.0)
    promo_uplift_pct: float = Field(default=0.0, ge=0.0, le=200.0)
    holding_cost_rate: float | None = Field(default=None, ge=0.02, le=1.0)
    stockout_cost_multiplier: float = Field(default=1.0, ge=0.1, le=10.0)
    ordering_cost: float | None = Field(default=None, ge=1.0, le=1000.0)
    horizon_days: int = Field(default=45, ge=14, le=90)
    random_seed: int = Field(default=42, ge=0, le=999999)
    n_replications: int = Field(default=50, ge=10, le=100)


class GenerateDataRequest(BaseModel):
    num_stores: int = Field(default=6, ge=2, le=12)
    num_skus: int = Field(default=10, ge=2, le=16)
    num_days: int = Field(default=365, ge=60, le=730)
    seed: int = Field(default=42, ge=0, le=999999)


class DatasetSummary(BaseModel):
    source: str
    seed: int
    num_stores: int
    num_skus: int
    num_days: int
    total_rows: int
    date_start: str
    date_end: str
    total_revenue: float
    total_units_sold: int
    warnings: list[str] = Field(default_factory=list)


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    dataset_loaded: bool
    num_series: int
    best_model: str


class FilterOption(BaseModel):
    id: str
    name: str
    meta: str = ""


class OverviewResponse(BaseModel):
    kpis: dict[str, Any]
    rebalancing_summary: dict[str, Any]
    rebalancing_applied: bool
    heatmap: list[dict[str, Any]]
    top_stockout_risks: list[dict[str, Any]]
    cost_comparison: list[dict[str, Any]]
    model_benchmark: list[dict[str, Any]]
    insights: list[dict[str, Any]]
    stores: list[FilterOption]
    skus: list[FilterOption]
    dataset_summary: DatasetSummary


class ForecastResponse(BaseModel):
    store_id: str
    sku_id: str
    best_model: str
    horizon_days: int
    backtest_days: int
    ensemble_weight: float
    conformal_delta: float
    series: list[dict[str, Any]]
    model_metrics: list[dict[str, Any]]
    feature_importances: list[dict[str, Any]]
    weekly_seasonality: list[dict[str, Any]]
    promo_lift_pct: float
    anomalies: list[dict[str, Any]]
    series_accuracy: list[dict[str, Any]]


class InventoryResponse(BaseModel):
    kpis: dict[str, Any]
    abc_xyz_matrix: list[dict[str, Any]]
    policies: list[dict[str, Any]]


class RebalancingResponse(BaseModel):
    kpis: dict[str, Any]
    routes: list[dict[str, Any]]
    store_comparison: list[dict[str, Any]]
    nodes: list[dict[str, Any]]
    warehouse_stock: dict[str, int]
    rebalancing_applied: bool
