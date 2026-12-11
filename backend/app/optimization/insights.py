"""Deterministic executive intelligence generator grounded in live ML & OR outputs."""

from __future__ import annotations

from app.data.models import RetailDataset
from app.forecasting.engine import ForecastArtifacts
from app.optimization.inventory import InventoryOptimizationResult
from app.optimization.transfers import RebalancingResult
from app.utils import safe_float


def generate_executive_insights(
    dataset: RetailDataset,
    forecast: ForecastArtifacts,
    policies: InventoryOptimizationResult,
    rebalancing: RebalancingResult,
) -> list[dict]:
    """Produce 5-6 ranked, actionable executive insights from current ML and OR artifacts."""
    insights: list[dict] = []
    pol_list = policies.policies

    # 1. Most urgent stockout risk
    risks = sorted(
        [p for p in pol_list if p["status"] == "STOCKOUT_RISK"],
        key=lambda p: (p["days_of_cover"], -p["annual_stockout_cost"]),
    )
    if risks:
        top = risks[0]
        insights.append(
            {
                "id": "insight-critical-stockout",
                "severity": "critical",
                "category": "Stockout",
                "title": f"Imminent Stockout: {top['store_name']} · {top['sku_name']}",
                "detail": (
                    f"Only {top['on_hand']} units on hand ({top['days_of_cover']}d cover vs. "
                    f"{top['lead_time_days']}d lead time, ROP {top['rop']}). Place an immediate "
                    f"replenishment order of {top['recommended_order_qty']} units."
                ),
                "impact_label": f"${round(top['annual_stockout_cost']):,}/yr exposure",
                "action_tab": "simulator",
                "store_id": top["store_id"],
                "sku_id": top["sku_id"],
            }
        )

    # 2. LP Rebalancing opportunity
    if rebalancing.kpis["total_routes"] > 0 and rebalancing.kpis["net_savings"] > 0:
        rk = rebalancing.kpis
        insights.append(
            {
                "id": "insight-lp-rebalance",
                "severity": "opportunity",
                "category": "Rebalancing",
                "title": f"LP Network Rebalance Eliminates {rk['risk_skus_before'] - rk['risk_skus_after']} Stockout Risks",
                "detail": (
                    f"Move {rk['total_units_moved']:,} units across {rk['total_routes']} routes "
                    f"({rk['warehouse_routes']} DC + {rk['lateral_routes']} lateral store transfers) "
                    f"to avoid ${rk['avoided_stockout_cost']:,.0f} in stockouts for ${rk['total_transfer_cost']:,.0f} freight."
                ),
                "impact_label": f"+${rk['net_savings']:,.0f} net savings",
                "action_tab": "rebalancing",
                "store_id": "ALL",
                "sku_id": "ALL",
            }
        )

    # 3. Perishable spoilage exposure
    spoilage = sorted(
        [p for p in pol_list if p.get("spoilage_risk")],
        key=lambda p: -p["spoilage_value"],
    )
    if spoilage:
        tot_spoil = sum(p["spoilage_value"] for p in spoilage)
        top_sp = spoilage[0]
        insights.append(
            {
                "id": "insight-perishable-spoilage",
                "severity": "critical",
                "category": "Spoilage",
                "title": f"Perishable Overstock Risk Across {len(spoilage)} Store-SKU(s)",
                "detail": (
                    f"{top_sp['store_name']} holds {top_sp['days_of_cover']}d cover of "
                    f"{top_sp['sku_name']} (>{int(top_sp['shelf_life_days'] or 12)}d shelf life). "
                    "Consider markdown promo or lateral transfer to high-velocity stores."
                ),
                "impact_label": f"${safe_float(tot_spoil, 0):,.0f} at-risk stock",
                "action_tab": "inventory",
                "store_id": top_sp["store_id"],
                "sku_id": top_sp["sku_id"],
            }
        )

    # 4. Working capital excess (non-perishable overstock)
    overstocks = sorted(
        [p for p in pol_list if p["status"] == "OVERSTOCK"],
        key=lambda p: -(p["inventory_value"]),
    )
    if overstocks:
        excess_val = sum(
            max(0.0, (p["on_hand"] - p["rop"]) * p["unit_cost"]) for p in overstocks
        )
        top_ov = overstocks[0]
        insights.append(
            {
                "id": "insight-working-capital",
                "severity": "opportunity",
                "category": "Working Capital",
                "title": f"Unlock Excess Capital in {len(overstocks)} Overstocked Nodes",
                "detail": (
                    f"{top_ov['store_name']} · {top_ov['sku_name']} carries {top_ov['days_of_cover']}d cover. "
                    "Pause inbound POs until inventory position draws down toward ROP."
                ),
                "impact_label": f"${excess_val:,.0f} excess capital",
                "action_tab": "inventory",
                "store_id": top_ov["store_id"],
                "sku_id": top_ov["sku_id"],
            }
        )

    # 5. Forecasting accuracy gain & ensemble weight
    best_m = min(forecast.model_metrics, key=lambda m: m["wape"])
    naive_m = next(
        (m for m in forecast.model_metrics if m["model_id"] == "seasonal_naive"), None
    )
    wape_gain = (
        safe_float(naive_m["wape"] - best_m["wape"], 1) if naive_m else 0.0
    )
    insights.append(
        {
            "id": "insight-forecast-accuracy",
            "severity": "info",
            "category": "Forecasting",
            "title": f"{best_m['model_name']} Cuts Error by {wape_gain} pts vs. Naive",
            "detail": (
                f"Achieves {best_m['wape']}% WAPE with conformal-calibrated P10–P90 "
                f"empirical coverage of {best_m['coverage_80'] or 80.0}% across "
                f"{len(dataset.stores_df)} stores × {len(dataset.skus_df)} SKUs."
            ),
            "impact_label": f"{best_m['wape']}% WAPE",
            "action_tab": "forecast",
            "store_id": "ALL",
            "sku_id": "ALL",
        }
    )

    # 6. Policy savings vs naive heuristic
    if policies.kpis["annual_savings_vs_naive"] > 0:
        insights.append(
            {
                "id": "insight-policy-savings",
                "severity": "opportunity",
                "category": "Working Capital",
                "title": "Stochastic (s, Q) Policy Outperforms Fixed 14-Day Rule",
                "detail": (
                    f"ABC-XYZ differentiated service levels achieve {policies.kpis['avg_fill_rate_pct']}% "
                    "expected fill rate while cutting combined holding, ordering, and stockout costs."
                ),
                "impact_label": f"+${policies.kpis['annual_savings_vs_naive']:,.0f}/yr saved",
                "action_tab": "replenishment",
                "store_id": "ALL",
                "sku_id": "ALL",
            }
        )

    return insights[:6]
