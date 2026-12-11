"""Application state container managing active dataset, snapshots, and ML/OR artifacts."""

from __future__ import annotations

from dataclasses import dataclass, field
from threading import RLock
import pandas as pd

from app.data import RetailDataset, generate_synthetic_dataset
from app.forecasting import ForecastArtifacts, run_forecasting_pipeline
from app.optimization import (
    InventoryOptimizationResult,
    RebalancingResult,
    apply_rebalancing_to_dataset,
    compute_inventory_policies,
    generate_executive_insights,
    solve_rebalancing_lp,
)
from app.schemas import DatasetSummary
from app.utils import safe_float


@dataclass
class AppState:
    """Thread-safe container holding the current dataset, snapshots, forecasts, and OR state."""

    dataset: RetailDataset | None = None
    original_inventory_df: pd.DataFrame | None = None
    original_warehouse_stock: dict[str, int] | None = None
    forecast: ForecastArtifacts | None = None
    policies: InventoryOptimizationResult | None = None
    rebalancing: RebalancingResult | None = None
    insights: list[dict] = field(default_factory=list)
    rebalancing_applied: bool = False
    last_rebalancing_params: dict = field(
        default_factory=lambda: {
            "transfer_base_cost": 1.5,
            "transfer_per_km_cost": 0.03,
            "warehouse_ship_cost": 0.8,
            "min_donor_cover_days": 10.0,
            "max_transfer_units": 500,
        }
    )
    dataset_summary: DatasetSummary | None = None
    _lock: RLock = field(default_factory=RLock)

    def initialize_default(self) -> None:
        ds = generate_synthetic_dataset(num_stores=6, num_skus=10, num_days=365, seed=42)
        self.load_dataset(ds)

    def _recompute_or_layer(self) -> None:
        assert self.dataset is not None and self.forecast is not None
        policies = compute_inventory_policies(self.dataset, self.forecast)
        rebalancing = solve_rebalancing_lp(
            self.dataset,
            policies,
            **self.last_rebalancing_params,
        )
        insights = generate_executive_insights(
            self.dataset, self.forecast, policies, rebalancing
        )
        self.policies = policies
        self.rebalancing = rebalancing
        self.insights = insights

    def load_dataset(self, dataset: RetailDataset) -> None:
        with self._lock:
            forecast = run_forecasting_pipeline(dataset, horizon_days=28, backtest_days=28)
            self.dataset = dataset
            self.original_inventory_df = dataset.inventory_df.copy()
            self.original_warehouse_stock = dict(dataset.warehouse_stock)
            self.rebalancing_applied = False
            self.forecast = forecast
            self._recompute_or_layer()

            sales_df = dataset.sales_df
            min_dt = pd.to_datetime(sales_df["date"]).min().strftime("%Y-%m-%d")
            max_dt = pd.to_datetime(sales_df["date"]).max().strftime("%Y-%m-%d")
            n_days = int(sales_df["date"].nunique())
            tot_rev = float((sales_df["sales"] * sales_df["price"]).sum())
            tot_units = int(sales_df["sales"].sum())

            self.dataset_summary = DatasetSummary(
                source=dataset.source,
                seed=dataset.seed,
                num_stores=int(len(dataset.stores_df)),
                num_skus=int(len(dataset.skus_df)),
                num_days=n_days,
                total_rows=int(len(sales_df)),
                date_start=min_dt,
                date_end=max_dt,
                total_revenue=safe_float(tot_rev, 2),
                total_units_sold=tot_units,
                warnings=list(dataset.warnings),
            )

    def apply_rebalancing(self) -> RebalancingResult:
        with self._lock:
            assert self.dataset is not None and self.rebalancing is not None
            if self.rebalancing.routes:
                self.dataset = apply_rebalancing_to_dataset(
                    self.dataset, self.rebalancing.routes
                )
                self.rebalancing_applied = True
                self._recompute_or_layer()
            return self.rebalancing

    def reset_inventory(self) -> RebalancingResult:
        with self._lock:
            assert (
                self.dataset is not None
                and self.original_inventory_df is not None
                and self.original_warehouse_stock is not None
            )
            self.dataset = RetailDataset(
                sales_df=self.dataset.sales_df,
                stores_df=self.dataset.stores_df,
                skus_df=self.dataset.skus_df,
                inventory_df=self.original_inventory_df.copy(),
                warehouse_stock=dict(self.original_warehouse_stock),
                source=self.dataset.source,
                seed=self.dataset.seed,
                warnings=list(self.dataset.warnings),
            )
            self.rebalancing_applied = False
            self._recompute_or_layer()
            return self.rebalancing


app_state = AppState()
