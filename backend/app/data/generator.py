"""Realistic multi-store synthetic retail dataset generator."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path
import numpy as np
import pandas as pd

from app.data.models import RetailDataset

STORE_PRESETS = [
    ("ST-01", "Downtown Flagship", "East", 40.7580, -73.9855, 1.38, 1.18),
    ("ST-02", "Midtown Express", "East", 40.7128, -74.0060, 1.12, 0.96),
    ("ST-03", "Northgate Plaza", "North", 42.3601, -71.0589, 1.02, 1.24),
    ("ST-04", "Lakeside Market", "Central", 41.8781, -87.6298, 1.20, 1.22),
    ("ST-05", "Sunbelt Superstore", "South", 33.7490, -84.3880, 1.08, 1.16),
    ("ST-06", "Bayfront Hub", "West", 37.7749, -122.4194, 0.92, 1.28),
    ("ST-07", "Harbor Point", "West", 34.0522, -118.2437, 1.28, 1.20),
    ("ST-08", "Capital Commons", "East", 38.9072, -77.0369, 0.98, 1.05),
    ("ST-09", "Heartland Depot", "Central", 39.0997, -94.5786, 0.85, 1.15),
    ("ST-10", "Gulf Coast Mart", "South", 29.7604, -95.3698, 1.14, 1.18),
    ("ST-11", "Cascadia Outlet", "West", 47.6062, -122.3321, 0.95, 1.21),
    ("ST-12", "Twin Pines Store", "North", 44.9778, -93.2650, 0.82, 1.14),
]

# (sku_id, sku_name, category, base_demand, cv_gamma_shape, unit_cost, unit_price,
#  holding_rate, ordering_cost, lead_time_days, lead_time_std, perishable, promo_lift)
SKU_PRESETS = [
    ("SKU-001", "Artisan Sparkling Water 12pk", "Beverages", 54.0, 22.0, 5.40, 10.99, 0.24, 48.0, 3.0, 0.6, False, 0.45),
    ("SKU-002", "Cold Brew Coffee 32oz", "Beverages", 38.0, 9.5, 3.20, 7.49, 0.26, 42.0, 4.0, 1.0, True, 0.52),
    ("SKU-003", "Organic Whole Milk 1gal", "Dairy & Fresh", 48.0, 18.0, 2.85, 5.79, 0.32, 36.0, 2.0, 0.5, True, 0.35),
    ("SKU-004", "Greek Yogurt Multipack", "Dairy & Fresh", 26.0, 6.0, 3.10, 6.99, 0.31, 40.0, 3.0, 0.9, True, 0.50),
    ("SKU-005", "Kettle Sea Salt Chips", "Snacks", 42.0, 16.0, 1.95, 4.49, 0.21, 35.0, 4.0, 0.8, False, 0.58),
    ("SKU-006", "Roasted Almond Trail Mix", "Snacks", 16.0, 4.2, 4.80, 10.49, 0.22, 50.0, 5.0, 1.4, False, 0.42),
    ("SKU-007", "Eco Laundry Detergent 64oz", "Household", 18.0, 12.0, 7.20, 15.99, 0.20, 75.0, 6.0, 1.2, False, 0.40),
    ("SKU-008", "Ultra Paper Towels 8-Roll", "Household", 24.0, 8.0, 6.50, 13.99, 0.23, 68.0, 5.0, 1.5, False, 0.48),
    ("SKU-009", "Craft Kombucha Mango", "Beverages", 11.0, 2.4, 2.40, 5.49, 0.29, 44.0, 4.0, 1.6, True, 0.62),
    ("SKU-010", "Premium Olive Oil 750ml", "Household", 7.5, 2.1, 8.90, 19.99, 0.20, 82.0, 7.0, 1.9, False, 0.38),
    ("SKU-011", "Protein Crunch Bars 6pk", "Snacks", 22.0, 7.0, 4.10, 8.99, 0.22, 46.0, 4.0, 1.0, False, 0.50),
    ("SKU-012", "Sourdough Artisan Loaf", "Dairy & Fresh", 20.0, 5.5, 2.20, 5.29, 0.32, 35.0, 2.0, 0.6, True, 0.36),
    ("SKU-013", "Electrolyte Hydration 6pk", "Beverages", 19.0, 4.5, 4.30, 9.49, 0.24, 52.0, 5.0, 1.3, False, 0.55),
    ("SKU-014", "Dishwasher Pods 42ct", "Household", 12.0, 14.0, 6.80, 14.49, 0.20, 72.0, 6.0, 1.1, False, 0.37),
    ("SKU-015", "Dark Chocolate Sea Salt", "Snacks", 14.0, 3.2, 2.10, 4.99, 0.23, 38.0, 4.0, 1.2, False, 0.60),
    ("SKU-016", "Aged Cheddar Block 8oz", "Dairy & Fresh", 15.0, 10.5, 2.95, 6.49, 0.30, 40.0, 3.0, 0.8, True, 0.40),
]


def generate_synthetic_dataset(
    num_stores: int = 6,
    num_skus: int = 10,
    num_days: int = 365,
    seed: int = 42,
    end_date: date | None = None,
) -> RetailDataset:
    """Generate a realistic multi-store, multi-SKU daily sales and inventory dataset."""
    num_stores = max(2, min(num_stores, len(STORE_PRESETS)))
    num_skus = max(2, min(num_skus, len(SKU_PRESETS)))
    num_days = max(60, min(num_days, 1095))

    rng = np.random.default_rng(seed)
    anchor_end = end_date or date(2026, 11, 30)
    start_dt = anchor_end - timedelta(days=num_days - 1)
    dates = pd.date_range(start=start_dt, end=anchor_end, freq="D")

    stores_df = pd.DataFrame(
        STORE_PRESETS[:num_stores],
        columns=[
            "store_id",
            "store_name",
            "region",
            "lat",
            "lon",
            "size_multiplier",
            "weekend_uplift",
        ],
    )
    skus_df = pd.DataFrame(
        SKU_PRESETS[:num_skus],
        columns=[
            "sku_id",
            "sku_name",
            "category",
            "base_demand",
            "gamma_shape",
            "unit_cost",
            "unit_price",
            "holding_cost_rate",
            "ordering_cost",
            "lead_time_days",
            "lead_time_std",
            "perishable",
            "promo_lift",
        ],
    )

    day_idx = np.arange(num_days, dtype=float)
    doy = dates.day_of_year.to_numpy(dtype=float)
    dow = dates.day_of_week.to_numpy(dtype=int)
    is_weekend = (dow >= 5).astype(float)
    is_friday = (dow == 4).astype(float)

    # Holiday boost around late Nov / Dec and midsummer
    annual_wave = 1.0 + 0.14 * np.sin(2.0 * np.pi * (doy - 140.0) / 365.25)
    holiday_boost = 1.0 + 0.22 * np.exp(-0.5 * ((doy - 350.0) / 14.0) ** 2)
    trend = 1.0 + 0.08 * (day_idx / max(1, num_days))

    sales_frames: list[pd.DataFrame] = []
    inventory_rows: list[dict] = []
    warehouse_stock: dict[str, int] = {}

    for s_idx, s_row in stores_df.iterrows():
        store_id = str(s_row["store_id"])
        size_mult = float(s_row["size_multiplier"])
        wknd_mult = float(s_row["weekend_uplift"])
        weekly_factor = np.where(
            is_weekend > 0, wknd_mult, np.where(is_friday > 0, 1.08, 0.93)
        )

        for k_idx, k_row in skus_df.iterrows():
            sku_id = str(k_row["sku_id"])
            base_d = float(k_row["base_demand"])
            shape = float(k_row["gamma_shape"])
            unit_price = float(k_row["unit_price"])
            unit_cost = float(k_row["unit_cost"])
            promo_lift = float(k_row["promo_lift"])

            # Store-SKU affinity factor
            affinity = float(rng.uniform(0.82, 1.22))

            # Generate promo windows (~10% of days in 3-5 day blocks)
            promo = np.zeros(num_days, dtype=int)
            discount_pct = np.zeros(num_days, dtype=float)
            pos = int(rng.integers(4, 18))
            while pos < num_days:
                dur = int(rng.integers(3, 6))
                disc = float(np.round(rng.uniform(0.15, 0.35), 2))
                end_pos = min(num_days, pos + dur)
                promo[pos:end_pos] = 1
                discount_pct[pos:end_pos] = disc
                pos = end_pos + int(rng.integers(18, 36))

            # Category-specific seasonality modulation
            cat = str(k_row["category"])
            cat_wave = (
                1.0 + 0.10 * np.sin(2.0 * np.pi * (doy - 120.0) / 365.25)
                if cat == "Beverages"
                else annual_wave
            )

            expected_rate = (
                base_d
                * size_mult
                * affinity
                * weekly_factor
                * cat_wave
                * holiday_boost
                * trend
                * (1.0 + promo * promo_lift * (0.7 + discount_pct))
            )
            expected_rate = np.clip(expected_rate, 0.5, None)

            # Overdispersed Gamma-Poisson counts
            gamma_rates = rng.gamma(shape=shape, scale=expected_rate / shape)
            daily_sales = rng.poisson(lam=np.clip(gamma_rates, 0.1, None))
            daily_prices = np.round(unit_price * (1.0 - discount_pct), 2)

            sales_frames.append(
                pd.DataFrame(
                    {
                        "date": dates,
                        "store_id": store_id,
                        "sku_id": sku_id,
                        "sales": daily_sales.astype(int),
                        "price": daily_prices,
                        "promo": promo,
                        "discount_pct": np.round(discount_pct, 2),
                    }
                )
            )

            # Deliberate realistic inventory imbalance across stores for rebalancing LP
            recent_mean = float(np.mean(daily_sales[-28:]))
            lead_time = float(k_row["lead_time_days"]) + float(
                np.round(rng.uniform(-0.3, 0.5), 1)
            )
            lead_time = max(1.0, round(lead_time, 1))
            lead_std = max(0.3, round(float(k_row["lead_time_std"]), 2))

            bucket = (s_idx * num_skus + k_idx) % 4
            if bucket == 0:
                # Critically low (stockout risk)
                cover_days = float(rng.uniform(1.5, 4.2))
                on_order = int(round(recent_mean * float(rng.uniform(0.0, 2.0))))
            elif bucket == 1:
                # Overstocked donor
                cover_days = float(rng.uniform(26.0, 44.0))
                on_order = 0
            else:
                # Balanced / near ROP
                cover_days = float(rng.uniform(8.5, 17.5))
                on_order = int(round(recent_mean * float(rng.uniform(0.0, 3.0))))

            on_hand = max(0, int(round(recent_mean * cover_days)))
            margin = max(0.5, unit_price - unit_cost)
            stockout_cost = round(margin * 1.45 + 0.5, 2)

            inventory_rows.append(
                {
                    "store_id": store_id,
                    "sku_id": sku_id,
                    "on_hand": on_hand,
                    "on_order": on_order,
                    "lead_time_days": lead_time,
                    "lead_time_std": lead_std,
                    "unit_cost": unit_cost,
                    "unit_price": unit_price,
                    "holding_cost_rate": float(k_row["holding_cost_rate"]),
                    "ordering_cost": float(k_row["ordering_cost"]),
                    "stockout_cost_per_unit": stockout_cost,
                }
            )

    sales_df = pd.concat(sales_frames, ignore_index=True)
    sales_df["date"] = pd.to_datetime(sales_df["date"])
    sales_df = sales_df.sort_values(["store_id", "sku_id", "date"]).reset_index(drop=True)

    inventory_df = pd.DataFrame(inventory_rows)

    # Central warehouse stock per SKU: enough to solve ~55-75% of deficits, leaving room for lateral transfers
    recent_cutoff = sales_df["date"].max() - pd.Timedelta(days=27)
    recent_sku_daily = (
        sales_df[sales_df["date"] >= recent_cutoff]
        .groupby("sku_id")["sales"]
        .sum()
        / 28.0
    )
    for sku_id, daily_tot in recent_sku_daily.items():
        warehouse_stock[str(sku_id)] = max(
            15, int(round(float(daily_tot) * float(rng.uniform(2.5, 4.5))))
        )

    return RetailDataset(
        sales_df=sales_df,
        stores_df=stores_df,
        skus_df=skus_df,
        inventory_df=inventory_df,
        warehouse_stock=warehouse_stock,
        source="synthetic",
        seed=seed,
        warnings=[],
    )


def save_sample_csv(dataset: RetailDataset, output_path: Path | None = None) -> Path:
    """Persist a clean sample CSV template using the canonical template exporter."""
    from app.data.loader import generate_csv_template_bytes

    target = output_path or (
        Path(__file__).resolve().parents[2] / "data" / "sample_retail_data.csv"
    )
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(generate_csv_template_bytes(dataset))
    return target
