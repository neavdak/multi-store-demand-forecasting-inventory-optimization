"""FastAPI integration tests covering all v2 Control Tower endpoints."""

from fastapi.testclient import TestClient

from app.main import app


def test_all_api_endpoints():
    with TestClient(app) as client:
        # 1. Health
        r = client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"
        assert r.json()["dataset_loaded"] is True

        # 2. Overview
        r = client.get("/api/overview")
        assert r.status_code == 200
        ov = r.json()
        assert len(ov["stores"]) >= 2
        assert len(ov["skus"]) >= 2
        assert len(ov["model_benchmark"]) == 4
        assert len(ov["insights"]) >= 3
        assert ov["rebalancing_applied"] is False

        first_store = ov["stores"][0]["id"]
        first_sku = ov["skus"][0]["id"]

        # 3. Forecast with custom horizon & upcoming promo
        r = client.get(
            "/api/forecast",
            params={
                "store_id": "ALL",
                "sku_id": "ALL",
                "horizon_days": 45,
                "promo_start_day": 7,
                "promo_days": 5,
                "promo_discount_pct": 0.25,
            },
        )
        assert r.status_code == 200
        fc_data = r.json()
        assert len([p for p in fc_data["series"] if p["phase"] == "forecast"]) == 45
        assert len(fc_data["weekly_seasonality"]) == 7

        r = client.get(
            "/api/forecast",
            params={"store_id": first_store, "sku_id": first_sku},
        )
        assert r.status_code == 200
        assert r.json()["store_id"] == first_store

        # 4. Inventory & Budget PO Optimizer
        r = client.get("/api/inventory")
        assert r.status_code == 200
        assert len(r.json()["abc_xyz_matrix"]) == 9
        assert len(r.json()["policies"]) > 0

        r = client.post("/api/inventory/budget-optimize", json={"max_budget": 3000.0})
        assert r.status_code == 200
        po_res = r.json()
        assert po_res["summary"]["total_po_spend"] <= 3000.0 + 1e-6

        # 5. Rebalancing LP Solve, Apply, and Reset
        r = client.post(
            "/api/rebalancing/solve",
            json={
                "transfer_base_cost": 1.2,
                "transfer_per_km_cost": 0.03,
                "warehouse_ship_cost": 0.7,
                "min_donor_cover_days": 9.0,
                "max_transfer_units": 400,
            },
        )
        assert r.status_code == 200
        reb = r.json()
        assert reb["kpis"]["net_savings"] >= 0
        assert len(reb["nodes"]) >= 3

        r = client.post("/api/rebalancing/apply")
        assert r.status_code == 200
        assert r.json()["rebalancing_applied"] is True

        r = client.post("/api/rebalancing/reset")
        assert r.status_code == 200
        assert r.json()["rebalancing_applied"] is False

        # 6. What-If Simulator with Monte Carlo
        r = client.post(
            "/api/simulate",
            json={
                "store_id": first_store,
                "sku_id": first_sku,
                "service_level": 0.97,
                "lead_time_multiplier": 1.4,
                "demand_shock_pct": 20.0,
                "horizon_days": 30,
                "n_replications": 50,
            },
        )
        assert r.status_code == 200
        sim = r.json()
        assert len(sim["frontier"]) == 11
        assert len(sim["trajectory"]) == 30
        assert sim["monte_carlo_summary"]["replications"] == 50

        # 7. Executive Markdown Report & Template CSV
        r = client.get("/api/report/markdown")
        assert r.status_code == 200
        assert "# OptiStock AI" in r.text

        r = client.get("/api/data/template")
        assert r.status_code == 200
        assert "date,store_id" in r.text

        # 8. Generate smaller dataset
        r = client.post(
            "/api/data/generate",
            json={"num_stores": 3, "num_skus": 4, "num_days": 90, "seed": 99},
        )
        assert r.status_code == 200
        summary = r.json()
        assert summary["num_stores"] == 3
        assert summary["num_skus"] == 4

        # 9. Upload minimal CSV
        csv_body = "\n".join(
            [
                "date,store_id,sku_id,sales",
                *[f"2026-03-{d:02d},S1,K1,{15 + (d % 4)}" for d in range(1, 29)],
                *[f"2026-03-{d:02d},S2,K1,{8 + (d % 3)}" for d in range(1, 29)],
            ]
        ).encode("utf-8")
        r = client.post(
            "/api/data/upload",
            files={"file": ("custom.csv", csv_body, "text/csv")},
        )
        assert r.status_code == 200
        assert r.json()["source"] == "csv:custom.csv"

        # 10. Restore default synthetic dataset
        r = client.post(
            "/api/data/generate",
            json={"num_stores": 6, "num_skus": 10, "num_days": 365, "seed": 42},
        )
        assert r.status_code == 200
