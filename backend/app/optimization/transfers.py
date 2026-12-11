"""Multi-store inventory rebalancing & warehouse allocation LP solver (SciPy HiGHS)."""

from __future__ import annotations

from dataclasses import dataclass
import math
import numpy as np
from scipy.optimize import linprog

from app.data.models import RetailDataset
from app.optimization.inventory import InventoryOptimizationResult
from app.utils import safe_float


@dataclass
class RebalancingResult:
    """Optimal warehouse allocation and lateral store-to-store transfer plan."""

    routes: list[dict]
    store_comparison: list[dict]
    nodes: list[dict]
    kpis: dict


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2.0) ** 2
    )
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def solve_rebalancing_lp(
    dataset: RetailDataset,
    policies: InventoryOptimizationResult,
    transfer_base_cost: float = 1.5,
    transfer_per_km_cost: float = 0.03,
    warehouse_ship_cost: float = 0.8,
    min_donor_cover_days: float = 10.0,
    max_transfer_units: int = 500,
) -> RebalancingResult:
    """Solve per-SKU network flow LP via HiGHS to minimize logistics + stockout costs."""
    stores_df = dataset.stores_df.reset_index(drop=True)
    skus_df = dataset.skus_df.reset_index(drop=True)
    n_stores = len(stores_df)

    store_ids = stores_df["store_id"].astype(str).tolist()
    store_names = dict(zip(store_ids, stores_df["store_name"].astype(str)))
    store_regions = dict(zip(store_ids, stores_df["region"].astype(str)))
    store_coords = {
        str(r["store_id"]): (float(r["lat"]), float(r["lon"]))
        for _, r in stores_df.iterrows()
    }
    sku_names = dict(
        zip(skus_df["sku_id"].astype(str), skus_df["sku_name"].astype(str))
    )

    dist_mat = np.zeros((n_stores, n_stores), dtype=float)
    for i in range(n_stores):
        lat1, lon1 = store_coords[store_ids[i]]
        for j in range(n_stores):
            if i != j:
                lat2, lon2 = store_coords[store_ids[j]]
                dist_mat[i, j] = _haversine_km(lat1, lon1, lat2, lon2)

    policy_map = {(p["store_id"], p["sku_id"]): p for p in policies.policies}
    edges = [(i, j) for i in range(n_stores) for j in range(n_stores) if i != j]
    n_edges = len(edges)
    n_vars = 2 * n_stores + n_edges

    routes: list[dict] = []
    before_cover_by_store: dict[str, list[float]] = {s: [] for s in store_ids}
    after_cover_by_store: dict[str, list[float]] = {s: [] for s in store_ids}
    before_units_by_store: dict[str, float] = {s: 0.0 for s in store_ids}
    after_units_by_store: dict[str, float] = {s: 0.0 for s in store_ids}
    before_risk_by_store: dict[str, int] = {s: 0 for s in store_ids}
    after_risk_by_store: dict[str, int] = {s: 0 for s in store_ids}

    total_avoided_stockout = 0.0
    total_transfer_cost = 0.0
    total_units_moved = 0
    warehouse_units_moved = 0
    lateral_units_moved = 0

    for sku_id in skus_df["sku_id"].astype(str).tolist():
        wh_avail = float(max(0, dataset.warehouse_stock.get(sku_id, 0)))

        on_hand = np.zeros(n_stores, dtype=float)
        mu_d = np.zeros(n_stores, dtype=float)
        rop = np.zeros(n_stores, dtype=float)
        target = np.zeros(n_stores, dtype=float)
        stockout_pen = np.zeros(n_stores, dtype=float)
        donor_cap = np.zeros(n_stores, dtype=float)

        for j, s_id in enumerate(store_ids):
            p = policy_map.get((s_id, sku_id))
            if not p:
                continue
            oh = float(p["on_hand"])
            oo = float(p["on_order"])
            mu = max(0.1, float(p["mean_daily_demand"]))
            r_val = float(p["rop"])
            tgt = r_val + 4.0 * mu
            s_cost = float(p.get("stockout_cost_per_unit", 8.0))

            on_hand[j] = oh
            mu_d[j] = mu
            rop[j] = r_val
            target[j] = tgt
            stockout_pen[j] = s_cost

            safe_floor = max(r_val, min_donor_cover_days * mu)
            donor_cap[j] = max(0.0, oh - safe_floor)

            before_units_by_store[s_id] += oh
            before_cover_by_store[s_id].append(oh / mu)
            if oh + oo < r_val:
                before_risk_by_store[s_id] += 1

        c = np.zeros(n_vars, dtype=float)
        c[:n_stores] = warehouse_ship_cost
        for e_idx, (i, j) in enumerate(edges):
            c[n_stores + e_idx] = (
                transfer_base_cost + transfer_per_km_cost * dist_mat[i, j]
            )
        c[n_stores + n_edges :] = stockout_pen

        rows_a: list[np.ndarray] = []
        rhs_b: list[float] = []

        wh_row = np.zeros(n_vars, dtype=float)
        wh_row[:n_stores] = 1.0
        rows_a.append(wh_row)
        rhs_b.append(wh_avail)

        for i in range(n_stores):
            d_row = np.zeros(n_vars, dtype=float)
            for e_idx, (src, _) in enumerate(edges):
                if src == i:
                    d_row[n_stores + e_idx] = 1.0
            rows_a.append(d_row)
            rhs_b.append(donor_cap[i])

        for j in range(n_stores):
            b_row = np.zeros(n_vars, dtype=float)
            b_row[j] = -1.0
            for e_idx, (src, dst) in enumerate(edges):
                if dst == j:
                    b_row[n_stores + e_idx] = -1.0
                elif src == j:
                    b_row[n_stores + e_idx] = 1.0
            b_row[n_stores + n_edges + j] = -1.0
            rows_a.append(b_row)
            rhs_b.append(on_hand[j] - target[j])

        bounds = (
            [(0.0, wh_avail) for _ in range(n_stores)]
            + [(0.0, float(max_transfer_units)) for _ in range(n_edges)]
            + [(0.0, None) for _ in range(n_stores)]
        )

        res = linprog(
            c=c,
            A_ub=np.vstack(rows_a),
            b_ub=np.array(rhs_b, dtype=float),
            bounds=bounds,
            method="highs",
        )

        sol = res.x if res.success and res.x is not None else np.zeros(n_vars)
        inbound = np.zeros(n_stores, dtype=float)
        outbound = np.zeros(n_stores, dtype=float)

        for j, s_id in enumerate(store_ids):
            units = int(round(float(sol[j])))
            if units >= 1:
                cost = units * warehouse_ship_cost
                avoided = units * stockout_pen[j]
                inbound[j] += units
                warehouse_units_moved += units
                total_units_moved += units
                total_transfer_cost += cost
                total_avoided_stockout += avoided
                routes.append(
                    {
                        "source_id": "WH-CENTRAL",
                        "source_name": "Central Warehouse",
                        "source_type": "warehouse",
                        "dest_id": s_id,
                        "dest_name": store_names[s_id],
                        "sku_id": sku_id,
                        "sku_name": sku_names.get(sku_id, sku_id),
                        "units": units,
                        "distance_km": 0.0,
                        "transfer_cost": safe_float(cost, 2),
                        "avoided_stockout_cost": safe_float(avoided, 2),
                        "net_savings": safe_float(avoided - cost, 2),
                    }
                )

        for e_idx, (i, j) in enumerate(edges):
            units = int(round(float(sol[n_stores + e_idx])))
            if units >= 1:
                src_id = store_ids[i]
                dst_id = store_ids[j]
                dist_km = float(dist_mat[i, j])
                unit_cost = transfer_base_cost + transfer_per_km_cost * dist_km
                cost = units * unit_cost
                avoided = units * stockout_pen[j]
                outbound[i] += units
                inbound[j] += units
                lateral_units_moved += units
                total_units_moved += units
                total_transfer_cost += cost
                total_avoided_stockout += avoided
                routes.append(
                    {
                        "source_id": src_id,
                        "source_name": store_names[src_id],
                        "source_type": "store",
                        "dest_id": dst_id,
                        "dest_name": store_names[dst_id],
                        "sku_id": sku_id,
                        "sku_name": sku_names.get(sku_id, sku_id),
                        "units": units,
                        "distance_km": safe_float(dist_km, 1),
                        "transfer_cost": safe_float(cost, 2),
                        "avoided_stockout_cost": safe_float(avoided, 2),
                        "net_savings": safe_float(avoided - cost, 2),
                    }
                )

        for j, s_id in enumerate(store_ids):
            p = policy_map.get((s_id, sku_id))
            if not p:
                continue
            new_oh = max(0.0, on_hand[j] + inbound[j] - outbound[j])
            oo = float(p["on_order"])
            after_units_by_store[s_id] += new_oh
            after_cover_by_store[s_id].append(new_oh / mu_d[j])
            if new_oh + oo < rop[j]:
                after_risk_by_store[s_id] += 1

    routes.sort(key=lambda r: r["net_savings"], reverse=True)

    store_comparison = []
    for s_id in store_ids:
        b_cov = (
            float(np.mean(before_cover_by_store[s_id]))
            if before_cover_by_store[s_id]
            else 0.0
        )
        a_cov = (
            float(np.mean(after_cover_by_store[s_id]))
            if after_cover_by_store[s_id]
            else 0.0
        )
        store_comparison.append(
            {
                "store_id": s_id,
                "store_name": store_names[s_id],
                "before_units": int(round(before_units_by_store[s_id])),
                "after_units": int(round(after_units_by_store[s_id])),
                "before_avg_cover_days": safe_float(b_cov, 1),
                "after_avg_cover_days": safe_float(a_cov, 1),
                "before_risk_skus": before_risk_by_store[s_id],
                "after_risk_skus": after_risk_by_store[s_id],
            }
        )

    # Geo-network nodes (Central Warehouse + stores)
    lats = [store_coords[s][0] for s in store_ids]
    lons = [store_coords[s][1] for s in store_ids]
    wh_lat = safe_float(float(np.mean(lats)) + 0.65, 4) if lats else 39.5
    wh_lon = safe_float(float(np.mean(lons)), 4) if lons else -90.0
    tot_wh_stock = sum(max(0, int(v)) for v in dataset.warehouse_stock.values())

    nodes = [
        {
            "id": "WH-CENTRAL",
            "name": "Central Warehouse",
            "node_type": "warehouse",
            "region": "Hub",
            "lat": wh_lat,
            "lon": wh_lon,
            "before_units": tot_wh_stock,
            "after_units": max(0, tot_wh_stock - warehouse_units_moved),
            "before_avg_cover_days": 0.0,
            "after_avg_cover_days": 0.0,
            "before_risk_skus": 0,
            "after_risk_skus": 0,
        }
    ]
    for sc in store_comparison:
        s_id = sc["store_id"]
        lat, lon = store_coords[s_id]
        nodes.append(
            {
                "id": s_id,
                "name": sc["store_name"],
                "node_type": "store",
                "region": store_regions.get(s_id, ""),
                "lat": safe_float(lat, 4),
                "lon": safe_float(lon, 4),
                "before_units": sc["before_units"],
                "after_units": sc["after_units"],
                "before_avg_cover_days": sc["before_avg_cover_days"],
                "after_avg_cover_days": sc["after_avg_cover_days"],
                "before_risk_skus": sc["before_risk_skus"],
                "after_risk_skus": sc["after_risk_skus"],
            }
        )

    net_savings = total_avoided_stockout - total_transfer_cost
    kpis = {
        "total_routes": len(routes),
        "warehouse_routes": sum(1 for r in routes if r["source_type"] == "warehouse"),
        "lateral_routes": sum(1 for r in routes if r["source_type"] == "store"),
        "total_units_moved": int(total_units_moved),
        "warehouse_units_moved": int(warehouse_units_moved),
        "lateral_units_moved": int(lateral_units_moved),
        "total_transfer_cost": safe_float(total_transfer_cost, 2),
        "avoided_stockout_cost": safe_float(total_avoided_stockout, 2),
        "net_savings": safe_float(net_savings, 2),
        "risk_skus_before": sum(before_risk_by_store.values()),
        "risk_skus_after": sum(after_risk_by_store.values()),
    }

    return RebalancingResult(
        routes=routes,
        store_comparison=store_comparison,
        nodes=nodes,
        kpis=kpis,
    )


def apply_rebalancing_to_dataset(
    dataset: RetailDataset, routes: list[dict]
) -> RetailDataset:
    """Return a copy of RetailDataset with executed rebalancing routes applied to stock."""
    inv_df = dataset.inventory_df.copy()
    wh_stock = dict(dataset.warehouse_stock)

    for r in routes:
        units = int(r["units"])
        if units <= 0:
            continue
        sku_id = str(r["sku_id"])
        dest_id = str(r["dest_id"])
        src_id = str(r["source_id"])

        dest_mask = (inv_df["store_id"] == dest_id) & (inv_df["sku_id"] == sku_id)
        if dest_mask.any():
            inv_df.loc[dest_mask, "on_hand"] = inv_df.loc[dest_mask, "on_hand"] + units

        if r["source_type"] == "warehouse":
            wh_stock[sku_id] = max(0, int(wh_stock.get(sku_id, 0)) - units)
        else:
            src_mask = (inv_df["store_id"] == src_id) & (inv_df["sku_id"] == sku_id)
            if src_mask.any():
                inv_df.loc[src_mask, "on_hand"] = (
                    inv_df.loc[src_mask, "on_hand"] - units
                ).clip(lower=0)

    return RetailDataset(
        sales_df=dataset.sales_df,
        stores_df=dataset.stores_df,
        skus_df=dataset.skus_df,
        inventory_df=inv_df,
        warehouse_stock=wh_stock,
        source=dataset.source,
        seed=dataset.seed,
        warnings=list(dataset.warnings),
    )
