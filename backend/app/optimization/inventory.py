"""ABC-XYZ segmentation, stochastic (s, Q) & (R, S) policies, spoilage, and PO budget LP."""

from __future__ import annotations

from dataclasses import dataclass
import math
import numpy as np
import pandas as pd
from scipy.optimize import linprog
from scipy.stats import norm

from app.data.models import RetailDataset
from app.forecasting.engine import ForecastArtifacts
from app.utils import safe_float

DEFAULT_SERVICE_LEVELS = {
    "AX": 0.98,
    "AY": 0.98,
    "AZ": 0.95,
    "BX": 0.95,
    "BY": 0.92,
    "BZ": 0.92,
    "CX": 0.90,
    "CY": 0.90,
    "CZ": 0.90,
}

REVIEW_PERIOD_DAYS = 7.0
PERISHABLE_SHELF_LIFE_DAYS = 12.0


@dataclass
class PolicyOverrides:
    """Optional parameter overrides used by the What-If simulator."""

    service_level: float | None = None
    lead_time_multiplier: float = 1.0
    lead_time_std_days: float | None = None
    demand_shock_pct: float = 0.0
    promo_uplift_pct: float = 0.0
    holding_cost_rate: float | None = None
    stockout_cost_multiplier: float = 1.0
    ordering_cost: float | None = None


@dataclass
class InventoryOptimizationResult:
    """Computed inventory policies, ABC-XYZ matrix, heatmap, and portfolio KPIs."""

    policies: list[dict]
    abc_xyz_matrix: list[dict]
    heatmap: list[dict]
    kpis: dict


def _normal_loss(z: float) -> float:
    """Standard normal loss function L(z) = phi(z) - z * (1 - Phi(z))."""
    return float(norm.pdf(z) - z * norm.sf(z))


def _evaluate_policy_costs(
    mu_d: float,
    sigma_d: float,
    lead_time: float,
    lead_time_std: float,
    service_level: float,
    unit_cost: float,
    holding_rate: float,
    ordering_cost: float,
    stockout_cost_per_unit: float,
    override_q: float | None = None,
    override_ss: float | None = None,
) -> dict[str, float]:
    """Compute (s, Q) parameters and expected annual holding, ordering, and stockout costs."""
    mu_d = max(0.05, mu_d)
    sigma_d = max(0.05, sigma_d)
    lead_time = max(0.5, lead_time)
    lead_time_std = max(0.0, lead_time_std)
    service_level = min(0.999, max(0.50, service_level))

    d_annual = mu_d * 365.0
    h_annual = max(0.01, unit_cost * holding_rate)
    sigma_lt = math.sqrt(lead_time * (sigma_d**2) + (mu_d**2) * (lead_time_std**2))
    sigma_lt = max(0.1, sigma_lt)

    if override_ss is None:
        z = float(norm.ppf(service_level))
        ss = max(0.0, z * sigma_lt)
    else:
        ss = max(0.0, override_ss)
        z = ss / sigma_lt

    rop = mu_d * lead_time + ss

    if override_q is None:
        eoq = math.sqrt(2.0 * d_annual * max(1.0, ordering_cost) / h_annual)
        eoq = max(1.0, float(round(eoq)))
    else:
        eoq = max(1.0, override_q)

    cycles_per_year = d_annual / eoq
    annual_holding = (eoq / 2.0 + ss) * h_annual
    annual_ordering = cycles_per_year * ordering_cost
    expected_shortage_per_cycle = sigma_lt * _normal_loss(z)
    annual_stockout = cycles_per_year * expected_shortage_per_cycle * stockout_cost_per_unit
    fill_rate = max(
        0.0,
        min(1.0, 1.0 - (expected_shortage_per_cycle / max(1.0, eoq))),
    )
    total_cost = annual_holding + annual_ordering + annual_stockout

    return {
        "z": z,
        "sigma_lt": sigma_lt,
        "safety_stock": ss,
        "rop": rop,
        "eoq": eoq,
        "annual_holding": annual_holding,
        "annual_ordering": annual_ordering,
        "annual_stockout": annual_stockout,
        "total_cost": total_cost,
        "fill_rate": fill_rate,
    }


def compute_inventory_policies(
    dataset: RetailDataset,
    forecast: ForecastArtifacts,
    overrides: PolicyOverrides | None = None,
    store_filter: str | None = None,
    sku_filter: str | None = None,
) -> InventoryOptimizationResult:
    """Compute ABC-XYZ classes, (s, Q) + (R, S) policies, spoilage, and exact cost KPIs."""
    ov = overrides or PolicyOverrides()

    sales_df = dataset.sales_df
    inv_df = dataset.inventory_df.copy()
    stores_map = dataset.stores_df.set_index("store_id").to_dict("index")
    skus_map = dataset.skus_df.set_index("sku_id").to_dict("index")

    rev_df = sales_df.assign(revenue=sales_df["sales"] * sales_df["price"])
    pair_stats = (
        rev_df.groupby(["store_id", "sku_id"])
        .agg(
            hist_mean=("sales", "mean"),
            hist_std=("sales", "std"),
            total_rev=("revenue", "sum"),
        )
        .reset_index()
    )
    pair_stats["hist_std"] = pair_stats["hist_std"].fillna(0.0)
    pair_stats["cv"] = pair_stats["hist_std"] / pair_stats["hist_mean"].clip(lower=0.1)

    pair_stats = pair_stats.sort_values("total_rev", ascending=False)
    grand_rev = max(1e-6, float(pair_stats["total_rev"].sum()))
    pair_stats["cum_share"] = pair_stats["total_rev"].cumsum() / grand_rev
    prev_share = pair_stats["cum_share"].shift(1, fill_value=0.0)
    pair_stats["abc"] = np.where(
        prev_share < 0.70, "A", np.where(prev_share < 0.90, "B", "C")
    )
    pair_stats["xyz"] = np.where(
        pair_stats["cv"] <= 0.35, "X", np.where(pair_stats["cv"] <= 0.65, "Y", "Z")
    )
    pair_stats["abc_xyz"] = pair_stats["abc"] + pair_stats["xyz"]
    seg_lookup = pair_stats.set_index(["store_id", "sku_id"]).to_dict("index")

    fc_stats = (
        forecast.future_df.groupby(["store_id", "sku_id"])
        .agg(
            fc_mean=("point", "mean"),
            fc_p10=("p10", "mean"),
            fc_p90=("p90", "mean"),
        )
        .to_dict("index")
    )

    demand_mult = max(
        0.1,
        (1.0 + ov.demand_shock_pct / 100.0) * (1.0 + ov.promo_uplift_pct / 100.0),
    )

    policies: list[dict] = []
    for _, row in inv_df.iterrows():
        s_id = str(row["store_id"])
        k_id = str(row["sku_id"])
        if store_filter and store_filter != "ALL" and s_id != store_filter:
            continue
        if sku_filter and sku_filter != "ALL" and k_id != sku_filter:
            continue

        s_meta = stores_map.get(s_id, {})
        k_meta = skus_map.get(k_id, {})
        seg = seg_lookup.get((s_id, k_id), {})
        fc = fc_stats.get((s_id, k_id), {})

        abc = str(seg.get("abc", "C"))
        xyz = str(seg.get("xyz", "Y"))
        abc_xyz = str(seg.get("abc_xyz", "CY"))

        base_mu = float(fc.get("fc_mean", seg.get("hist_mean", 5.0)))
        mu_d = max(0.1, base_mu * demand_mult)

        p10_mean = float(fc.get("fc_p10", base_mu * 0.8))
        p90_mean = float(fc.get("fc_p90", base_mu * 1.2))
        spread_sigma = max(0.0, (p90_mean - p10_mean) / 2.563)
        bt_rmse = float(forecast.series_rmse.get((s_id, k_id), 1.0))
        sigma_d = max(bt_rmse, spread_sigma, 0.10 * mu_d) * math.sqrt(demand_mult)

        lead_time = max(0.5, float(row["lead_time_days"]) * ov.lead_time_multiplier)
        lead_time_std = (
            max(0.0, float(ov.lead_time_std_days))
            if ov.lead_time_std_days is not None
            else float(row["lead_time_std"]) * ov.lead_time_multiplier
        )

        target_sl = (
            min(0.999, max(0.50, float(ov.service_level)))
            if ov.service_level is not None
            else DEFAULT_SERVICE_LEVELS.get(abc_xyz, 0.92)
        )

        unit_cost = float(row["unit_cost"])
        unit_price = float(row["unit_price"])
        holding_rate = (
            max(0.02, float(ov.holding_cost_rate))
            if ov.holding_cost_rate is not None
            else float(row["holding_cost_rate"])
        )
        ordering_cost = (
            max(1.0, float(ov.ordering_cost))
            if ov.ordering_cost is not None
            else float(row["ordering_cost"])
        )
        stockout_cost = max(
            0.1, float(row["stockout_cost_per_unit"]) * ov.stockout_cost_multiplier
        )

        opt = _evaluate_policy_costs(
            mu_d=mu_d,
            sigma_d=sigma_d,
            lead_time=lead_time,
            lead_time_std=lead_time_std,
            service_level=target_sl,
            unit_cost=unit_cost,
            holding_rate=holding_rate,
            ordering_cost=ordering_cost,
            stockout_cost_per_unit=stockout_cost,
        )

        naive = _evaluate_policy_costs(
            mu_d=mu_d,
            sigma_d=sigma_d,
            lead_time=lead_time,
            lead_time_std=lead_time_std,
            service_level=0.85,
            unit_cost=unit_cost,
            holding_rate=holding_rate,
            ordering_cost=ordering_cost,
            stockout_cost_per_unit=stockout_cost,
            override_q=max(1.0, round(14.0 * mu_d)),
            override_ss=max(0.5, 2.5 * mu_d),
        )

        on_hand = int(row["on_hand"])
        on_order = int(row["on_order"])
        inv_pos = on_hand + on_order
        rop_int = int(round(opt["rop"]))
        ss_int = int(round(opt["safety_stock"]))
        eoq_int = int(round(opt["eoq"]))

        # Periodic Review (R, S) policy with R = 7 days
        protection_days = lead_time + REVIEW_PERIOD_DAYS
        sigma_pr = math.sqrt(
            protection_days * (sigma_d**2) + (mu_d**2) * (lead_time_std**2)
        )
        order_up_to_s = int(
            round(mu_d * protection_days + opt["z"] * max(0.1, sigma_pr))
        )
        order_up_to_s = max(rop_int, order_up_to_s)
        periodic_order_qty = max(0, order_up_to_s - inv_pos)

        if inv_pos < rop_int:
            status = "STOCKOUT_RISK"
            rec_order = max(eoq_int, rop_int + eoq_int - inv_pos)
        elif on_hand > rop_int + 1.5 * eoq_int:
            status = "OVERSTOCK"
            rec_order = 0
        else:
            status = "HEALTHY"
            rec_order = 0

        days_of_cover = on_hand / max(0.1, mu_d)
        inv_value = on_hand * unit_cost
        c_over = max(0.01, unit_cost * holding_rate)
        newsvendor_cr = stockout_cost / (stockout_cost + c_over)

        perishable = bool(k_meta.get("perishable", False))
        shelf_life_days = PERISHABLE_SHELF_LIFE_DAYS if perishable else None
        spoilage_risk = bool(
            perishable and shelf_life_days is not None and days_of_cover > shelf_life_days
        )
        at_risk_spoilage_units = (
            max(0, int(round(on_hand - mu_d * PERISHABLE_SHELF_LIFE_DAYS)))
            if spoilage_risk
            else 0
        )
        spoilage_value = at_risk_spoilage_units * unit_cost

        policies.append(
            {
                "store_id": s_id,
                "store_name": str(s_meta.get("store_name", s_id)),
                "region": str(s_meta.get("region", "")),
                "sku_id": k_id,
                "sku_name": str(k_meta.get("sku_name", k_id)),
                "category": str(k_meta.get("category", "General")),
                "abc": abc,
                "xyz": xyz,
                "abc_xyz": abc_xyz,
                "on_hand": on_hand,
                "on_order": on_order,
                "inventory_position": inv_pos,
                "mean_daily_demand": safe_float(mu_d, 2),
                "demand_std": safe_float(sigma_d, 2),
                "lead_time_days": safe_float(lead_time, 1),
                "lead_time_std": safe_float(lead_time_std, 2),
                "service_level": safe_float(target_sl, 4),
                "z_score": safe_float(opt["z"], 3),
                "sigma_lt": safe_float(opt["sigma_lt"], 2),
                "safety_stock": ss_int,
                "rop": rop_int,
                "eoq": eoq_int,
                "review_period_days": int(REVIEW_PERIOD_DAYS),
                "order_up_to_level": order_up_to_s,
                "periodic_order_qty": int(periodic_order_qty),
                "newsvendor_cr": safe_float(newsvendor_cr, 3),
                "recommended_order_qty": int(rec_order),
                "days_of_cover": safe_float(days_of_cover, 1),
                "status": status,
                "perishable": perishable,
                "shelf_life_days": shelf_life_days,
                "spoilage_risk": spoilage_risk,
                "at_risk_spoilage_units": at_risk_spoilage_units,
                "spoilage_value": safe_float(spoilage_value, 2),
                "unit_cost": safe_float(unit_cost, 2),
                "unit_price": safe_float(unit_price, 2),
                "holding_cost_rate": safe_float(holding_rate, 3),
                "ordering_cost": safe_float(ordering_cost, 2),
                "stockout_cost_per_unit": safe_float(stockout_cost, 2),
                "inventory_value": safe_float(inv_value, 2),
                "annual_holding_cost": safe_float(opt["annual_holding"], 2),
                "annual_ordering_cost": safe_float(opt["annual_ordering"], 2),
                "annual_stockout_cost": safe_float(opt["annual_stockout"], 2),
                "total_annual_cost": safe_float(opt["total_cost"], 2),
                "naive_holding_cost": safe_float(naive["annual_holding"], 2),
                "naive_ordering_cost": safe_float(naive["annual_ordering"], 2),
                "naive_stockout_cost": safe_float(naive["annual_stockout"], 2),
                "naive_annual_cost": safe_float(naive["total_cost"], 2),
                "annual_savings_vs_naive": safe_float(
                    naive["total_cost"] - opt["total_cost"], 2
                ),
                "expected_fill_rate": safe_float(opt["fill_rate"] * 100.0, 2),
            }
        )

    matrix: list[dict] = []
    tot_rev = max(
        1e-6, sum(p["mean_daily_demand"] * 365.0 * p["unit_price"] for p in policies)
    )
    for abc_cls in ["A", "B", "C"]:
        for xyz_cls in ["X", "Y", "Z"]:
            code = f"{abc_cls}{xyz_cls}"
            sub = [p for p in policies if p["abc_xyz"] == code]
            cell_rev = sum(
                p["mean_daily_demand"] * 365.0 * p["unit_price"] for p in sub
            )
            matrix.append(
                {
                    "code": code,
                    "abc": abc_cls,
                    "xyz": xyz_cls,
                    "count": len(sub),
                    "revenue_share_pct": safe_float(cell_rev / tot_rev * 100.0, 1),
                    "avg_service_level": safe_float(
                        (np.mean([p["service_level"] for p in sub]) * 100.0)
                        if sub
                        else DEFAULT_SERVICE_LEVELS[code] * 100.0,
                        1,
                    ),
                    "stockout_risk_count": sum(
                        1 for p in sub if p["status"] == "STOCKOUT_RISK"
                    ),
                    "total_value": safe_float(sum(p["inventory_value"] for p in sub), 2),
                }
            )

    heatmap: list[dict] = []
    if policies:
        p_df = pd.DataFrame(policies)
        for (s_id, s_name, cat), grp in p_df.groupby(
            ["store_id", "store_name", "category"], sort=False
        ):
            avg_cov = float(grp["days_of_cover"].mean())
            risk_cnt = int((grp["status"] == "STOCKOUT_RISK").sum())
            over_cnt = int((grp["status"] == "OVERSTOCK").sum())
            cell_status = (
                "STOCKOUT_RISK"
                if risk_cnt > 0 and avg_cov < 8.0
                else ("OVERSTOCK" if over_cnt > 0 and avg_cov > 22.0 else "HEALTHY")
            )
            heatmap.append(
                {
                    "store_id": str(s_id),
                    "store_name": str(s_name),
                    "category": str(cat),
                    "avg_days_of_cover": safe_float(avg_cov, 1),
                    "stockout_risk_count": risk_cnt,
                    "overstock_count": over_cnt,
                    "status": cell_status,
                }
            )

    tot_holding = sum(p["annual_holding_cost"] for p in policies)
    tot_ordering = sum(p["annual_ordering_cost"] for p in policies)
    tot_stockout = sum(p["annual_stockout_cost"] for p in policies)
    tot_annual = sum(p["total_annual_cost"] for p in policies)
    tot_naive_holding = sum(p["naive_holding_cost"] for p in policies)
    tot_naive_ordering = sum(p["naive_ordering_cost"] for p in policies)
    tot_naive_stockout = sum(p["naive_stockout_cost"] for p in policies)
    tot_naive = sum(p["naive_annual_cost"] for p in policies)
    tot_inv_val = sum(p["inventory_value"] for p in policies)
    tot_spoilage_val = sum(p["spoilage_value"] for p in policies)
    avg_fill = (
        float(np.mean([p["expected_fill_rate"] for p in policies]))
        if policies
        else 100.0
    )

    kpis = {
        "total_series": len(policies),
        "stockout_risk_count": sum(1 for p in policies if p["status"] == "STOCKOUT_RISK"),
        "overstock_count": sum(1 for p in policies if p["status"] == "OVERSTOCK"),
        "healthy_count": sum(1 for p in policies if p["status"] == "HEALTHY"),
        "spoilage_risk_count": sum(1 for p in policies if p["spoilage_risk"]),
        "total_spoilage_value": safe_float(tot_spoilage_val, 2),
        "total_inventory_value": safe_float(tot_inv_val, 2),
        "total_annual_holding_cost": safe_float(tot_holding, 2),
        "total_annual_ordering_cost": safe_float(tot_ordering, 2),
        "total_annual_stockout_cost": safe_float(tot_stockout, 2),
        "total_annual_cost": safe_float(tot_annual, 2),
        "naive_annual_holding_cost": safe_float(tot_naive_holding, 2),
        "naive_annual_ordering_cost": safe_float(tot_naive_ordering, 2),
        "naive_annual_stockout_cost": safe_float(tot_naive_stockout, 2),
        "naive_annual_cost": safe_float(tot_naive, 2),
        "annual_savings_vs_naive": safe_float(tot_naive - tot_annual, 2),
        "avg_fill_rate_pct": safe_float(avg_fill, 2),
        "total_recommended_order_units": sum(
            p["recommended_order_qty"] for p in policies
        ),
        "avg_safety_stock_units": safe_float(
            float(np.mean([p["safety_stock"] for p in policies])) if policies else 0.0,
            1,
        ),
    }

    return InventoryOptimizationResult(
        policies=policies,
        abc_xyz_matrix=matrix,
        heatmap=heatmap,
        kpis=kpis,
    )


def optimize_po_budget(
    policies: list[dict], max_budget: float | None = None
) -> dict:
    """Solve a capital-constrained LP (HiGHS) allocating PO budget to maximize avoided stockout value."""
    candidates = [
        p
        for p in policies
        if p["recommended_order_qty"] > 0 or p["inventory_position"] < p["rop"] * 1.15
    ]

    # Normalize target qty (use recommended_order_qty, or gap to ROP+EOQ for near-ROP items)
    prep: list[tuple[dict, int, float]] = []
    for p in candidates:
        qty = (
            int(p["recommended_order_qty"])
            if p["recommended_order_qty"] > 0
            else max(1, int(round(p["rop"] + p["eoq"] * 0.5 - p["inventory_position"])))
        )
        # Value per unit ordered: weighted by urgency (below-ROP items carry higher avoided penalty)
        urgency = 1.25 if p["status"] == "STOCKOUT_RISK" else 0.65
        abc_weight = 1.2 if p["abc"] == "A" else (1.05 if p["abc"] == "B" else 0.9)
        unit_benefit = max(0.5, float(p["stockout_cost_per_unit"]) * urgency * abc_weight)
        prep.append((p, qty, unit_benefit))

    unconstrained_spend = sum(qty * float(p["unit_cost"]) for p, qty, _ in prep)

    if not prep:
        return {
            "summary": {
                "max_budget": max_budget,
                "unconstrained_spend": 0.0,
                "total_po_spend": 0.0,
                "budget_utilization_pct": 0.0,
                "total_units_funded": 0,
                "total_units_requested": 0,
                "total_avoided_stockout_value": 0.0,
                "portfolio_roi": 0.0,
                "orders_funded": 0,
                "total_candidates": 0,
            },
            "orders": [],
            "by_category": [],
        }

    if max_budget is None or max_budget >= unconstrained_spend:
        allocated = [float(qty) for _, qty, _ in prep]
    elif max_budget <= 0:
        allocated = [0.0 for _ in prep]
    else:
        n = len(prep)
        c = np.array([-benefit for _, _, benefit in prep], dtype=float)
        a_ub = np.array([[float(p["unit_cost"]) for p, _, _ in prep]], dtype=float)
        b_ub = np.array([float(max_budget)], dtype=float)
        bounds = [(0.0, float(qty)) for _, qty, _ in prep]
        res = linprog(c=c, A_ub=a_ub, b_ub=b_ub, bounds=bounds, method="highs")
        if res.success and res.x is not None:
            allocated = [max(0.0, float(x)) for x in res.x]
        else:
            allocated = [0.0 for _ in prep]

        # Enforce integer floor & top-up within remaining budget by ROI
        int_alloc = [int(math.floor(x)) for x in allocated]
        spent = sum(int_alloc[i] * float(prep[i][0]["unit_cost"]) for i in range(n))
        rem = float(max_budget) - spent
        roi_order = sorted(
            range(n),
            key=lambda i: prep[i][2] / max(0.01, float(prep[i][0]["unit_cost"])),
            reverse=True,
        )
        for i in roi_order:
            uc = float(prep[i][0]["unit_cost"])
            cap = prep[i][1]
            if int_alloc[i] < cap and rem >= uc:
                add_u = min(cap - int_alloc[i], int(math.floor(rem / uc)))
                if add_u > 0:
                    int_alloc[i] += add_u
                    rem -= add_u * uc
        allocated = [float(x) for x in int_alloc]

    orders: list[dict] = []
    cat_agg: dict[str, dict] = {}
    tot_spend = 0.0
    tot_avoided = 0.0
    tot_funded = 0
    tot_requested = 0

    for (p, req_qty, benefit), alloc_f in zip(prep, allocated):
        alloc_qty = int(round(alloc_f))
        uc = float(p["unit_cost"])
        po_cost = alloc_qty * uc
        avoided_val = alloc_qty * benefit
        roi = avoided_val / max(0.01, po_cost) if alloc_qty > 0 else benefit / max(0.01, uc)
        fill_pct = (alloc_qty / max(1, req_qty)) * 100.0

        tot_spend += po_cost
        tot_avoided += avoided_val
        tot_funded += alloc_qty
        tot_requested += req_qty

        cat = str(p["category"])
        if cat not in cat_agg:
            cat_agg[cat] = {"category": cat, "po_spend": 0.0, "avoided_value": 0.0, "units": 0}
        cat_agg[cat]["po_spend"] += po_cost
        cat_agg[cat]["avoided_value"] += avoided_val
        cat_agg[cat]["units"] += alloc_qty

        orders.append(
            {
                "store_id": p["store_id"],
                "store_name": p["store_name"],
                "sku_id": p["sku_id"],
                "sku_name": p["sku_name"],
                "category": cat,
                "abc_xyz": p["abc_xyz"],
                "status": p["status"],
                "days_of_cover": p["days_of_cover"],
                "unit_cost": safe_float(uc, 2),
                "requested_qty": req_qty,
                "allocated_qty": alloc_qty,
                "fill_pct": safe_float(fill_pct, 1),
                "po_cost": safe_float(po_cost, 2),
                "avoided_stockout_value": safe_float(avoided_val, 2),
                "roi_multiple": safe_float(roi, 2),
            }
        )

    orders.sort(key=lambda o: (o["allocated_qty"] > 0, o["roi_multiple"]), reverse=True)
    for rank, o in enumerate(orders, start=1):
        o["priority_rank"] = rank

    by_category = [
        {
            "category": c["category"],
            "po_spend": safe_float(c["po_spend"], 2),
            "avoided_value": safe_float(c["avoided_value"], 2),
            "units": c["units"],
        }
        for c in sorted(cat_agg.values(), key=lambda x: x["po_spend"], reverse=True)
    ]

    util_pct = (
        (tot_spend / max(1.0, float(max_budget)) * 100.0)
        if max_budget is not None and max_budget > 0
        else (100.0 if tot_spend > 0 else 0.0)
    )

    return {
        "summary": {
            "max_budget": safe_float(max_budget, 2) if max_budget is not None else None,
            "unconstrained_spend": safe_float(unconstrained_spend, 2),
            "total_po_spend": safe_float(tot_spend, 2),
            "budget_utilization_pct": safe_float(min(100.0, util_pct), 1),
            "total_units_funded": tot_funded,
            "total_units_requested": tot_requested,
            "total_avoided_stockout_value": safe_float(tot_avoided, 2),
            "portfolio_roi": safe_float(tot_avoided / max(0.01, tot_spend), 2) if tot_spend > 0 else 0.0,
            "orders_funded": sum(1 for o in orders if o["allocated_qty"] > 0),
            "total_candidates": len(orders),
        },
        "orders": orders,
        "by_category": by_category,
    }
