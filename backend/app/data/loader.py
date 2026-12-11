"""Custom CSV ingestion, validation, normalization, and template export."""

from __future__ import annotations

import hashlib
import io
import numpy as np
import pandas as pd

from app.data.models import RetailDataset

REQUIRED_COLUMNS = {"date", "store_id", "sku_id", "sales"}


def _deterministic_coord(key: str, base: float, span: float) -> float:
    digest = hashlib.sha256(key.encode("utf-8")).digest()
    frac = int.from_bytes(digest[:4], "big") / float(2**32 - 1)
    return round(base + (frac - 0.5) * span, 4)


def load_from_csv_bytes(
    content: bytes, filename: str = "uploaded.csv"
) -> tuple[RetailDataset, list[str]]:
    """Parse and validate a custom retail CSV into a RetailDataset."""
    if not content or not content.strip():
        raise ValueError("Uploaded CSV file is empty.")

    try:
        raw_df = pd.read_csv(io.BytesIO(content))
    except Exception as exc:
        raise ValueError(f"Could not parse CSV '{filename}': {exc}") from exc

    if raw_df.empty:
        raise ValueError("CSV contains headers but zero data rows.")

    raw_df.columns = [str(c).strip().lower() for c in raw_df.columns]
    missing = REQUIRED_COLUMNS - set(raw_df.columns)
    if missing:
        raise ValueError(
            f"Missing required CSV columns: {', '.join(sorted(missing))}. "
            "Required columns are: date, store_id, sku_id, sales."
        )

    warnings: list[str] = []
    df = raw_df.copy()

    # Clean IDs
    df["store_id"] = df["store_id"].astype(str).str.strip()
    df["sku_id"] = df["sku_id"].astype(str).str.strip()
    df = df[(df["store_id"] != "") & (df["sku_id"] != "")]
    if df.empty:
        raise ValueError("No valid store_id / sku_id rows found in CSV.")

    # Parse dates
    df["date"] = pd.to_datetime(df["date"], errors="coerce")
    bad_dates = int(df["date"].isna().sum())
    if bad_dates > 0:
        if bad_dates == len(df):
            raise ValueError("All rows have unparseable dates.")
        warnings.append(f"Dropped {bad_dates} row(s) with unparseable dates.")
        df = df.dropna(subset=["date"])

    # Parse sales
    df["sales"] = pd.to_numeric(df["sales"], errors="coerce")
    if df["sales"].isna().any():
        bad_sales = int(df["sales"].isna().sum())
        warnings.append(f"Filled {bad_sales} non-numeric sales value(s) with 0.")
        df["sales"] = df["sales"].fillna(0.0)

    if (df["sales"] < 0).any():
        neg_count = int((df["sales"] < 0).sum())
        warnings.append(f"Clamped {neg_count} negative sales value(s) to 0.")
        df["sales"] = df["sales"].clip(lower=0.0)
    df["sales"] = df["sales"].round().astype(int)

    # Optional columns with defaults
    if "promo" in df.columns:
        df["promo"] = (
            pd.to_numeric(df["promo"], errors="coerce").fillna(0).gt(0).astype(int)
        )
    else:
        df["promo"] = 0

    if "discount_pct" in df.columns:
        df["discount_pct"] = (
            pd.to_numeric(df["discount_pct"], errors="coerce")
            .fillna(0.0)
            .clip(0.0, 0.9)
        )
    else:
        df["discount_pct"] = np.where(df["promo"] > 0, 0.2, 0.0)

    if "price" in df.columns:
        df["price"] = pd.to_numeric(df["price"], errors="coerce")
        if df["price"].isna().all():
            df["price"] = 10.0
        else:
            median_price = float(df["price"].median())
            df["price"] = df["price"].fillna(median_price).clip(lower=0.1)
    else:
        df["price"] = 10.0
        warnings.append("Column 'price' missing; defaulted unit price to $10.00.")

    # Deduplicate (date, store_id, sku_id)
    dup_count = int(df.duplicated(subset=["date", "store_id", "sku_id"]).sum())
    if dup_count > 0:
        warnings.append(
            f"Aggregated {dup_count} duplicate (date, store_id, sku_id) row(s)."
        )

    agg_dict: dict[str, str] = {
        "sales": "sum",
        "price": "mean",
        "promo": "max",
        "discount_pct": "max",
    }
    meta_cols = [
        "store_name",
        "region",
        "sku_name",
        "category",
        "unit_cost",
        "on_hand",
        "on_order",
        "lead_time_days",
        "lead_time_std",
        "lat",
        "lon",
    ]
    for col in meta_cols:
        if col in df.columns:
            agg_dict[col] = "last"

    grouped = (
        df.sort_values("date")
        .groupby(["date", "store_id", "sku_id"], as_index=False)
        .agg(agg_dict)
    )

    # Ensure dense date grid across existing (store_id, sku_id) pairs
    min_dt = grouped["date"].min()
    max_dt = grouped["date"].max()
    total_days = int((max_dt - min_dt).days) + 1
    if total_days < 14:
        raise ValueError(
            f"Dataset spans only {total_days} day(s); at least 14 days are required for forecasting."
        )

    all_dates = pd.date_range(start=min_dt, end=max_dt, freq="D")
    pairs = grouped[["store_id", "sku_id"]].drop_duplicates()
    full_index = pd.MultiIndex.from_frame(
        pairs.assign(_key=1)
        .merge(pd.DataFrame({"date": all_dates, "_key": 1}), on="_key")
        .drop(columns="_key")[["date", "store_id", "sku_id"]]
    )

    sales_core = (
        grouped.set_index(["date", "store_id", "sku_id"])[
            ["sales", "price", "promo", "discount_pct"]
        ]
        .reindex(full_index)
    )
    missing_gap_rows = int(sales_core["sales"].isna().sum())
    if missing_gap_rows > 0:
        warnings.append(
            f"Filled {missing_gap_rows} missing calendar day(s) across series with 0 sales."
        )
        sales_core["sales"] = sales_core["sales"].fillna(0).astype(int)
        sales_core["promo"] = sales_core["promo"].fillna(0).astype(int)
        sales_core["discount_pct"] = sales_core["discount_pct"].fillna(0.0)
        sales_core["price"] = (
            sales_core.groupby(level=[1, 2])["price"].ffill().bfill().fillna(10.0)
        )

    sales_df = (
        sales_core.reset_index()
        .sort_values(["store_id", "sku_id", "date"])
        .reset_index(drop=True)
    )

    # Build stores_df
    unique_stores = sorted(pairs["store_id"].unique().tolist())
    store_rows = []
    for s_id in unique_stores:
        sub = grouped[grouped["store_id"] == s_id]
        s_name = (
            str(sub["store_name"].dropna().iloc[-1])
            if "store_name" in sub.columns and not sub["store_name"].dropna().empty
            else f"Store {s_id}"
        )
        region = (
            str(sub["region"].dropna().iloc[-1])
            if "region" in sub.columns and not sub["region"].dropna().empty
            else "National"
        )
        lat = (
            float(pd.to_numeric(sub["lat"], errors="coerce").dropna().iloc[-1])
            if "lat" in sub.columns
            and not pd.to_numeric(sub["lat"], errors="coerce").dropna().empty
            else _deterministic_coord(f"lat:{s_id}", 38.5, 10.0)
        )
        lon = (
            float(pd.to_numeric(sub["lon"], errors="coerce").dropna().iloc[-1])
            if "lon" in sub.columns
            and not pd.to_numeric(sub["lon"], errors="coerce").dropna().empty
            else _deterministic_coord(f"lon:{s_id}", -92.0, 26.0)
        )
        store_rows.append(
            {
                "store_id": s_id,
                "store_name": s_name,
                "region": region,
                "lat": lat,
                "lon": lon,
                "size_multiplier": 1.0,
                "weekend_uplift": 1.15,
            }
        )
    stores_df = pd.DataFrame(store_rows)

    # Build skus_df
    unique_skus = sorted(pairs["sku_id"].unique().tolist())
    sku_rows = []
    for k_id in unique_skus:
        sub = grouped[grouped["sku_id"] == k_id]
        k_name = (
            str(sub["sku_name"].dropna().iloc[-1])
            if "sku_name" in sub.columns and not sub["sku_name"].dropna().empty
            else f"SKU {k_id}"
        )
        category = (
            str(sub["category"].dropna().iloc[-1])
            if "category" in sub.columns and not sub["category"].dropna().empty
            else "General Retail"
        )
        unit_price = round(float(sub["price"].median()), 2)
        if "unit_cost" in sub.columns and not pd.to_numeric(
            sub["unit_cost"], errors="coerce"
        ).dropna().empty:
            unit_cost = round(
                float(pd.to_numeric(sub["unit_cost"], errors="coerce").dropna().iloc[-1]),
                2,
            )
        else:
            unit_cost = round(max(0.25, unit_price * 0.48), 2)

        lt = (
            float(pd.to_numeric(sub["lead_time_days"], errors="coerce").dropna().iloc[-1])
            if "lead_time_days" in sub.columns
            and not pd.to_numeric(sub["lead_time_days"], errors="coerce").dropna().empty
            else 4.0
        )
        lt_std = (
            float(pd.to_numeric(sub["lead_time_std"], errors="coerce").dropna().iloc[-1])
            if "lead_time_std" in sub.columns
            and not pd.to_numeric(sub["lead_time_std"], errors="coerce").dropna().empty
            else 1.0
        )
        sku_rows.append(
            {
                "sku_id": k_id,
                "sku_name": k_name,
                "category": category,
                "base_demand": float(sub["sales"].mean()),
                "gamma_shape": 10.0,
                "unit_cost": unit_cost,
                "unit_price": unit_price,
                "holding_cost_rate": 0.24,
                "ordering_cost": 48.0,
                "lead_time_days": max(1.0, lt),
                "lead_time_std": max(0.2, lt_std),
                "perishable": False,
                "promo_lift": 0.40,
            }
        )
    skus_df = pd.DataFrame(sku_rows)

    # Build inventory_df from latest row per pair or deterministic fallback
    rng = np.random.default_rng(101)
    has_on_hand = "on_hand" in grouped.columns and not grouped["on_hand"].isna().all()
    if not has_on_hand:
        warnings.append(
            "Column 'on_hand' missing; synthesized initial store stock levels from recent demand."
        )

    sku_lookup = skus_df.set_index("sku_id")
    recent_cutoff = max_dt - pd.Timedelta(days=27)
    recent_means = (
        sales_df[sales_df["date"] >= recent_cutoff]
        .groupby(["store_id", "sku_id"])["sales"]
        .mean()
        .to_dict()
    )

    inv_rows = []
    for idx, pair in pairs.reset_index(drop=True).iterrows():
        s_id = str(pair["store_id"])
        k_id = str(pair["sku_id"])
        sub = grouped[(grouped["store_id"] == s_id) & (grouped["sku_id"] == k_id)]
        k_meta = sku_lookup.loc[k_id]
        recent_mean = max(0.5, float(recent_means.get((s_id, k_id), 5.0)))

        if has_on_hand and not pd.to_numeric(sub["on_hand"], errors="coerce").dropna().empty:
            on_hand = max(
                0,
                int(
                    round(
                        float(
                            pd.to_numeric(sub["on_hand"], errors="coerce").dropna().iloc[-1]
                        )
                    )
                ),
            )
        else:
            cover = (
                float(rng.uniform(2.0, 4.5))
                if idx % 4 == 0
                else (
                    float(rng.uniform(25.0, 38.0))
                    if idx % 4 == 1
                    else float(rng.uniform(9.0, 16.0))
                )
            )
            on_hand = max(0, int(round(recent_mean * cover)))

        if "on_order" in sub.columns and not pd.to_numeric(
            sub["on_order"], errors="coerce"
        ).dropna().empty:
            on_order = max(
                0,
                int(
                    round(
                        float(
                            pd.to_numeric(sub["on_order"], errors="coerce")
                            .dropna()
                            .iloc[-1]
                        )
                    )
                ),
            )
        else:
            on_order = 0

        lt = (
            float(pd.to_numeric(sub["lead_time_days"], errors="coerce").dropna().iloc[-1])
            if "lead_time_days" in sub.columns
            and not pd.to_numeric(sub["lead_time_days"], errors="coerce").dropna().empty
            else float(k_meta["lead_time_days"])
        )
        lt_std = (
            float(pd.to_numeric(sub["lead_time_std"], errors="coerce").dropna().iloc[-1])
            if "lead_time_std" in sub.columns
            and not pd.to_numeric(sub["lead_time_std"], errors="coerce").dropna().empty
            else float(k_meta["lead_time_std"])
        )
        unit_cost = float(k_meta["unit_cost"])
        unit_price = float(k_meta["unit_price"])
        margin = max(0.5, unit_price - unit_cost)

        inv_rows.append(
            {
                "store_id": s_id,
                "sku_id": k_id,
                "on_hand": on_hand,
                "on_order": on_order,
                "lead_time_days": max(1.0, lt),
                "lead_time_std": max(0.2, lt_std),
                "unit_cost": unit_cost,
                "unit_price": unit_price,
                "holding_cost_rate": float(k_meta["holding_cost_rate"]),
                "ordering_cost": float(k_meta["ordering_cost"]),
                "stockout_cost_per_unit": round(margin * 1.45 + 0.5, 2),
            }
        )

    inventory_df = pd.DataFrame(inv_rows)

    recent_sku_daily = (
        sales_df[sales_df["date"] >= recent_cutoff]
        .groupby("sku_id")["sales"]
        .sum()
        / min(28, total_days)
    )
    warehouse_stock = {
        str(k_id): max(10, int(round(float(val) * 3.5)))
        for k_id, val in recent_sku_daily.items()
    }

    return (
        RetailDataset(
            sales_df=sales_df,
            stores_df=stores_df,
            skus_df=skus_df,
            inventory_df=inventory_df,
            warehouse_stock=warehouse_stock,
            source=f"csv:{filename}",
            seed=0,
            warnings=warnings,
        ),
        warnings,
    )


def generate_csv_template_bytes(dataset: RetailDataset) -> bytes:
    """Export a clean downloadable CSV containing sales and store/SKU/inventory metadata."""
    merged = (
        dataset.sales_df.merge(
            dataset.stores_df[["store_id", "store_name", "region", "lat", "lon"]],
            on="store_id",
            how="left",
        )
        .merge(
            dataset.skus_df[["sku_id", "sku_name", "category", "unit_cost"]],
            on="sku_id",
            how="left",
        )
        .merge(
            dataset.inventory_df[
                ["store_id", "sku_id", "on_hand", "on_order", "lead_time_days", "lead_time_std"]
            ],
            on=["store_id", "sku_id"],
            how="left",
        )
    )
    merged["date"] = pd.to_datetime(merged["date"]).dt.strftime("%Y-%m-%d")
    cols = [
        "date",
        "store_id",
        "store_name",
        "region",
        "lat",
        "lon",
        "sku_id",
        "sku_name",
        "category",
        "sales",
        "price",
        "unit_cost",
        "promo",
        "discount_pct",
        "on_hand",
        "on_order",
        "lead_time_days",
        "lead_time_std",
    ]
    return merged[cols].to_csv(index=False).encode("utf-8")
