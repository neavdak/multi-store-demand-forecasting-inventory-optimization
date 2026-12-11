"""Interactive What-If simulation, service-level cost frontier, and 50-run Monte Carlo trajectory."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
import numpy as np
import pandas as pd

from app.data.models import RetailDataset
from app.forecasting.engine import ForecastArtifacts
from app.optimization.inventory import (
    InventoryOptimizationResult,
    PolicyOverrides,
    compute_inventory_policies,
)
from app.utils import safe_float


@dataclass
class SimulationParams:
    """Parameters driving the interactive What-If simulator."""

    store_id: str = "ALL"
    sku_id: str = "ALL"
    service_level: float = 0.95
    lead_time_multiplier: float = 1.0
    lead_time_std_days: float | None = None
    demand_shock_pct: float = 0.0
    promo_uplift_pct: float = 0.0
    holding_cost_rate: float | None = None
    stockout_cost_multiplier: float = 1.0
    ordering_cost: float | None = None
    horizon_days: int = 45
    random_seed: int = 42
    n_replications: int = 50


FRONTIER_SERVICE_LEVELS = [
    0.80,
    0.85,
    0.88,
    0.90,
    0.92,
    0.94,
    0.95,
    0.96,
    0.97,
    0.98,
    0.99,
]


def _simulate_s_q_mc(
    initial_on_hand: np.ndarray,
    rop: np.ndarray,
    order_qty: np.ndarray,
    demand_draws: np.ndarray,
    lead_time_draws: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Vectorized (s, Q) simulation across (n_series, n_replications, n_days)."""
    n_series, n_reps, n_days = demand_draws.shape
    on_hand_hist = np.zeros((n_series, n_reps, n_days), dtype=float)
    stockout_hist = np.zeros((n_series, n_reps, n_days), dtype=float)
    received_hist = np.zeros((n_series, n_reps, n_days), dtype=float)

    oh = np.repeat(initial_on_hand[:, None], n_reps, axis=1).astype(float)
    # Pipeline ring buffer for arrivals up to 30 days ahead
    max_lt = 30
    pipeline = np.zeros((n_series, n_reps, n_days + max_lt), dtype=float)

    rop_b = rop[:, None]
    qty_b = np.maximum(1.0, np.round(order_qty))[:, None]

    for t in range(n_days):
        arriving = pipeline[:, :, t]
        oh += arriving
        received_hist[:, :, t] = arriving

        d = demand_draws[:, :, t]
        shortage = np.maximum(0.0, d - oh)
        oh = np.maximum(0.0, oh - d)

        on_hand_hist[:, :, t] = oh
        stockout_hist[:, :, t] = shortage

        on_order = np.sum(pipeline[:, :, t + 1 :], axis=2)
        inv_pos = oh + on_order
        trigger = inv_pos <= rop_b
        if np.any(trigger):
            lt_int = np.clip(np.rint(lead_time_draws[:, :, t]).astype(int), 1, max_lt - 1)
            s_idx, r_idx = np.where(trigger)
            arr_t = t + lt_int[s_idx, r_idx]
            pipeline[s_idx, r_idx, arr_t] += qty_b[s_idx, 0]

    return on_hand_hist, stockout_hist, received_hist


def run_what_if_simulation(
    dataset: RetailDataset,
    forecast: ForecastArtifacts,
    baseline_policies: InventoryOptimizationResult,
    params: SimulationParams,
) -> dict:
    """Compare Baseline vs What-If policies, build cost frontier, and run 50-replication Monte Carlo."""
    s_filter = params.store_id if params.store_id != "ALL" else None
    k_filter = params.sku_id if params.sku_id != "ALL" else None

    base_slice = [
        p
        for p in baseline_policies.policies
        if (s_filter is None or p["store_id"] == s_filter)
        and (k_filter is None or p["sku_id"] == k_filter)
    ]
    if not base_slice:
        base_slice = baseline_policies.policies

    base_kpis = {
        "total_annual_cost": safe_float(
            sum(p["total_annual_cost"] for p in base_slice), 2
        ),
        "holding_cost": safe_float(sum(p["annual_holding_cost"] for p in base_slice), 2),
        "ordering_cost": safe_float(
            sum(p["annual_ordering_cost"] for p in base_slice), 2
        ),
        "stockout_cost": safe_float(
            sum(p["annual_stockout_cost"] for p in base_slice), 2
        ),
        "avg_safety_stock": safe_float(
            float(np.mean([p["safety_stock"] for p in base_slice])), 1
        ),
        "working_capital": safe_float(
            sum((p["eoq"] / 2.0 + p["safety_stock"]) * p["unit_cost"] for p in base_slice),
            2,
        ),
        "fill_rate_pct": safe_float(
            float(np.mean([p["expected_fill_rate"] for p in base_slice])), 2
        ),
        "at_risk_count": sum(1 for p in base_slice if p["status"] == "STOCKOUT_RISK"),
        "recommended_order_units": sum(
            p["recommended_order_qty"] for p in base_slice
        ),
    }

    overrides = PolicyOverrides(
        service_level=params.service_level,
        lead_time_multiplier=params.lead_time_multiplier,
        lead_time_std_days=params.lead_time_std_days,
        demand_shock_pct=params.demand_shock_pct,
        promo_uplift_pct=params.promo_uplift_pct,
        holding_cost_rate=params.holding_cost_rate,
        stockout_cost_multiplier=params.stockout_cost_multiplier,
        ordering_cost=params.ordering_cost,
    )
    sim_res = compute_inventory_policies(
        dataset,
        forecast,
        overrides=overrides,
        store_filter=s_filter,
        sku_filter=k_filter,
    )
    sim_slice = sim_res.policies

    sim_kpis = {
        "total_annual_cost": safe_float(
            sum(p["total_annual_cost"] for p in sim_slice), 2
        ),
        "holding_cost": safe_float(sum(p["annual_holding_cost"] for p in sim_slice), 2),
        "ordering_cost": safe_float(
            sum(p["annual_ordering_cost"] for p in sim_slice), 2
        ),
        "stockout_cost": safe_float(
            sum(p["annual_stockout_cost"] for p in sim_slice), 2
        ),
        "avg_safety_stock": safe_float(
            float(np.mean([p["safety_stock"] for p in sim_slice])), 1
        ),
        "working_capital": safe_float(
            sum((p["eoq"] / 2.0 + p["safety_stock"]) * p["unit_cost"] for p in sim_slice),
            2,
        ),
        "fill_rate_pct": safe_float(
            float(np.mean([p["expected_fill_rate"] for p in sim_slice])), 2
        ),
        "at_risk_count": sum(1 for p in sim_slice if p["status"] == "STOCKOUT_RISK"),
        "recommended_order_units": sum(
            p["recommended_order_qty"] for p in sim_slice
        ),
    }

    deltas = {
        "total_annual_cost": safe_float(
            sim_kpis["total_annual_cost"] - base_kpis["total_annual_cost"], 2
        ),
        "holding_cost": safe_float(
            sim_kpis["holding_cost"] - base_kpis["holding_cost"], 2
        ),
        "ordering_cost": safe_float(
            sim_kpis["ordering_cost"] - base_kpis["ordering_cost"], 2
        ),
        "stockout_cost": safe_float(
            sim_kpis["stockout_cost"] - base_kpis["stockout_cost"], 2
        ),
        "avg_safety_stock": safe_float(
            sim_kpis["avg_safety_stock"] - base_kpis["avg_safety_stock"], 1
        ),
        "working_capital": safe_float(
            sim_kpis["working_capital"] - base_kpis["working_capital"], 2
        ),
        "fill_rate_pct": safe_float(
            sim_kpis["fill_rate_pct"] - base_kpis["fill_rate_pct"], 2
        ),
        "at_risk_count": sim_kpis["at_risk_count"] - base_kpis["at_risk_count"],
    }

    frontier: list[dict] = []
    for sl in FRONTIER_SERVICE_LEVELS:
        f_ov = PolicyOverrides(
            service_level=sl,
            lead_time_multiplier=params.lead_time_multiplier,
            lead_time_std_days=params.lead_time_std_days,
            demand_shock_pct=params.demand_shock_pct,
            promo_uplift_pct=params.promo_uplift_pct,
            holding_cost_rate=params.holding_cost_rate,
            stockout_cost_multiplier=params.stockout_cost_multiplier,
            ordering_cost=params.ordering_cost,
        )
        f_res = compute_inventory_policies(
            dataset,
            forecast,
            overrides=f_ov,
            store_filter=s_filter,
            sku_filter=k_filter,
        )
        f_list = f_res.policies
        frontier.append(
            {
                "service_level": sl,
                "service_level_pct": safe_float(sl * 100.0, 1),
                "holding_cost": safe_float(
                    sum(p["annual_holding_cost"] for p in f_list), 2
                ),
                "ordering_cost": safe_float(
                    sum(p["annual_ordering_cost"] for p in f_list), 2
                ),
                "stockout_cost": safe_float(
                    sum(p["annual_stockout_cost"] for p in f_list), 2
                ),
                "total_cost": safe_float(
                    sum(p["total_annual_cost"] for p in f_list), 2
                ),
                "avg_safety_stock": safe_float(
                    float(np.mean([p["safety_stock"] for p in f_list])), 1
                ),
            }
        )

    optimal_point = min(frontier, key=lambda pt: pt["total_cost"])

    # 50-Replication Vectorized Monte Carlo Simulation
    rng = np.random.default_rng(params.random_seed)
    h_days = max(14, min(90, int(params.horizon_days)))
    n_reps = max(10, min(100, int(params.n_replications)))
    start_dt = pd.to_datetime(dataset.sales_df["date"]).max().date() + timedelta(days=1)

    base_map = {(p["store_id"], p["sku_id"]): p for p in base_slice}
    n_series = len(sim_slice)

    mu_arr = np.array([max(0.1, float(p["mean_daily_demand"])) for p in sim_slice])
    sig_arr = np.array([max(0.1, float(p["demand_std"])) for p in sim_slice])
    lt_arr = np.array([max(1.0, float(p["lead_time_days"])) for p in sim_slice])
    lt_std_arr = np.array([max(0.1, float(p["lead_time_std"])) for p in sim_slice])
    sc_arr = np.array([max(0.1, float(p["stockout_cost_per_unit"])) for p in sim_slice])

    shape_arr = np.maximum(0.5, (mu_arr**2) / np.maximum(0.01, sig_arr**2))
    scale_arr = (sig_arr**2) / np.maximum(0.05, mu_arr)

    demand_draws = np.round(
        rng.gamma(
            shape=shape_arr[:, None, None],
            scale=scale_arr[:, None, None],
            size=(n_series, n_reps, h_days),
        )
    )
    lt_draws = np.clip(
        rng.normal(
            loc=lt_arr[:, None, None],
            scale=lt_std_arr[:, None, None],
            size=(n_series, n_reps, h_days),
        ),
        1.0,
        25.0,
    )

    base_oh_init = np.array(
        [float(base_map.get((p["store_id"], p["sku_id"]), p)["on_hand"]) for p in sim_slice]
    )
    base_rop = np.array(
        [float(base_map.get((p["store_id"], p["sku_id"]), p)["rop"]) for p in sim_slice]
    )
    base_eoq = np.array(
        [float(base_map.get((p["store_id"], p["sku_id"]), p)["eoq"]) for p in sim_slice]
    )

    opt_oh_init = np.array([float(p["on_hand"]) for p in sim_slice])
    opt_rop = np.array([float(p["rop"]) for p in sim_slice])
    opt_eoq = np.array([float(p["eoq"]) for p in sim_slice])

    base_oh_mc, base_so_mc, _ = _simulate_s_q_mc(
        base_oh_init, base_rop, base_eoq, demand_draws, lt_draws
    )
    opt_oh_mc, opt_so_mc, opt_rec_mc = _simulate_s_q_mc(
        opt_oh_init, opt_rop, opt_eoq, demand_draws, lt_draws
    )

    # Aggregate across series per replication and day: shape (n_reps, h_days)
    port_demand = np.sum(demand_draws, axis=0)
    port_base_oh = np.sum(base_oh_mc, axis=0)
    port_opt_oh = np.sum(opt_oh_mc, axis=0)
    port_base_so = np.sum(base_so_mc, axis=0)
    port_opt_so = np.sum(opt_so_mc, axis=0)
    port_opt_rec = np.sum(opt_rec_mc, axis=0)

    total_rop = float(sum(p["rop"] for p in sim_slice))
    total_ss = float(sum(p["safety_stock"] for p in sim_slice))

    trajectory: list[dict] = []
    for day_idx in range(h_days):
        cur_date = start_dt + timedelta(days=day_idx)
        opt_p10 = float(np.percentile(port_opt_oh[:, day_idx], 10))
        opt_p50 = float(np.percentile(port_opt_oh[:, day_idx], 50))
        opt_p90 = float(np.percentile(port_opt_oh[:, day_idx], 90))
        trajectory.append(
            {
                "day": day_idx + 1,
                "date": cur_date.isoformat(),
                "demand": safe_float(float(np.mean(port_demand[:, day_idx])), 1),
                "baseline_on_hand": safe_float(float(np.mean(port_base_oh[:, day_idx])), 1),
                "optimized_on_hand": safe_float(opt_p50, 1),
                "opt_p10": safe_float(opt_p10, 1),
                "opt_p50": safe_float(opt_p50, 1),
                "opt_p90": safe_float(opt_p90, 1),
                "ci_width": safe_float(max(0.0, opt_p90 - opt_p10), 1),
                "rop": safe_float(total_rop, 1),
                "safety_stock": safe_float(total_ss, 1),
                "baseline_stockout": safe_float(float(np.mean(port_base_so[:, day_idx])), 1),
                "optimized_stockout": safe_float(float(np.mean(port_opt_so[:, day_idx])), 1),
                "order_received": safe_float(float(np.mean(port_opt_rec[:, day_idx])), 1),
            }
        )

    # Monte Carlo risk summary across the 50 replications
    rep_base_tot_so = np.sum(port_base_so, axis=1)
    rep_opt_tot_so = np.sum(port_opt_so, axis=1)
    rep_base_lost_usd = np.sum(np.sum(base_so_mc, axis=2) * sc_arr[:, None], axis=0)
    rep_opt_lost_usd = np.sum(np.sum(opt_so_mc, axis=2) * sc_arr[:, None], axis=0)

    cvar_thresh = np.percentile(rep_opt_tot_so, 95)
    cvar_tail = rep_opt_tot_so[rep_opt_tot_so >= cvar_thresh]
    cvar_95_opt = float(np.mean(cvar_tail)) if len(cvar_tail) else float(cvar_thresh)

    base_cvar_thresh = np.percentile(rep_base_tot_so, 95)
    base_cvar_tail = rep_base_tot_so[rep_base_tot_so >= base_cvar_thresh]
    cvar_95_base = (
        float(np.mean(base_cvar_tail)) if len(base_cvar_tail) else float(base_cvar_thresh)
    )

    # Histogram of What-If total stockout units across replications
    max_so = float(max(np.max(rep_opt_tot_so), 1.0))
    counts, edges = np.histogram(rep_opt_tot_so, bins=8, range=(0.0, max_so))
    distribution_bins = [
        {
            "bucket": f"{int(round(edges[i]))}–{int(round(edges[i + 1]))}",
            "count": int(counts[i]),
        }
        for i in range(len(counts))
    ]

    monte_carlo_summary = {
        "replications": n_reps,
        "baseline_stockout_prob_pct": safe_float(float(np.mean(rep_base_tot_so > 0)) * 100.0, 1),
        "what_if_stockout_prob_pct": safe_float(float(np.mean(rep_opt_tot_so > 0)) * 100.0, 1),
        "baseline_cvar_95_units": safe_float(cvar_95_base, 1),
        "what_if_cvar_95_units": safe_float(cvar_95_opt, 1),
        "baseline_expected_lost_sales_usd": safe_float(float(np.mean(rep_base_lost_usd)), 2),
        "what_if_expected_lost_sales_usd": safe_float(float(np.mean(rep_opt_lost_usd)), 2),
        "distribution_bins": distribution_bins,
    }

    return {
        "scope": {
            "store_id": params.store_id,
            "sku_id": params.sku_id,
            "series_count": len(sim_slice),
        },
        "baseline_kpis": base_kpis,
        "what_if_kpis": sim_kpis,
        "deltas": deltas,
        "optimal_service_level": optimal_point["service_level"],
        "optimal_service_level_pct": optimal_point["service_level_pct"],
        "frontier": frontier,
        "trajectory": trajectory,
        "monte_carlo_summary": monte_carlo_summary,
    }
