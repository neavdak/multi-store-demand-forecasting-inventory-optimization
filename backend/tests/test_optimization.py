"""Tests for (s, Q)/(R, S) inventory, PO budget LP, rebalancing, insights, and Monte Carlo."""

from app.data import generate_synthetic_dataset
from app.forecasting import run_forecasting_pipeline
from app.optimization import (
    SimulationParams,
    compute_inventory_policies,
    generate_executive_insights,
    optimize_po_budget,
    run_what_if_simulation,
    solve_rebalancing_lp,
)


def test_inventory_policies_po_lp_rebalancing_and_insights():
    ds = generate_synthetic_dataset(num_stores=4, num_skus=5, num_days=150, seed=42)
    fc = run_forecasting_pipeline(ds, horizon_days=14, backtest_days=21)
    pol = compute_inventory_policies(ds, fc)

    assert len(pol.policies) == 20
    assert len(pol.abc_xyz_matrix) == 9
    for p in pol.policies:
        assert p["abc"] in {"A", "B", "C"}
        assert p["xyz"] in {"X", "Y", "Z"}
        assert p["eoq"] >= 1
        assert p["safety_stock"] >= 0
        assert p["rop"] >= p["safety_stock"]
        assert p["order_up_to_level"] >= p["rop"]

    # Exact naive component sum matches naive_annual_cost
    k = pol.kpis
    naive_sum = (
        k["naive_annual_holding_cost"]
        + k["naive_annual_ordering_cost"]
        + k["naive_annual_stockout_cost"]
    )
    assert abs(naive_sum - k["naive_annual_cost"]) < 1.0

    # Capital-constrained PO budget LP respects budget strictly
    po_capped = optimize_po_budget(pol.policies, max_budget=1800.0)
    assert po_capped["summary"]["total_po_spend"] <= 1800.0 + 1e-6
    assert po_capped["summary"]["orders_funded"] >= 1

    po_zero = optimize_po_budget(pol.policies, max_budget=0.0)
    assert po_zero["summary"]["total_po_spend"] == 0.0

    reb = solve_rebalancing_lp(ds, pol)
    assert reb.kpis["total_routes"] >= 1
    assert reb.kpis["net_savings"] > 0
    assert reb.kpis["risk_skus_after"] <= reb.kpis["risk_skus_before"]
    assert len(reb.nodes) == 5  # 1 warehouse + 4 stores

    insights = generate_executive_insights(ds, fc, pol, reb)
    assert len(insights) >= 3


def test_what_if_simulator_frontier_and_monte_carlo_fan():
    ds = generate_synthetic_dataset(num_stores=3, num_skus=3, num_days=120, seed=9)
    fc = run_forecasting_pipeline(ds, horizon_days=14, backtest_days=14)
    pol = compute_inventory_policies(ds, fc)

    sim = run_what_if_simulation(
        ds,
        fc,
        pol,
        SimulationParams(
            store_id="ALL",
            sku_id="ALL",
            service_level=0.96,
            demand_shock_pct=15.0,
            horizon_days=30,
            n_replications=50,
        ),
    )

    frontier = sim["frontier"]
    assert len(frontier) == 11
    for prev, curr in zip(frontier, frontier[1:]):
        assert curr["holding_cost"] >= prev["holding_cost"]
        assert curr["stockout_cost"] <= prev["stockout_cost"]

    assert len(sim["trajectory"]) == 30
    for pt in sim["trajectory"]:
        assert pt["opt_p10"] <= pt["opt_p50"] <= pt["opt_p90"]

    mc = sim["monte_carlo_summary"]
    assert mc["replications"] == 50
    assert len(mc["distribution_bins"]) == 8
    assert sim["what_if_kpis"]["avg_safety_stock"] > 0
