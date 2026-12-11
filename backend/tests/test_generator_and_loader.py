"""Tests for synthetic retail dataset generator and custom CSV loader."""

import pytest

from app.data import (
    generate_csv_template_bytes,
    generate_synthetic_dataset,
    load_from_csv_bytes,
)


def test_synthetic_dataset_dimensions_and_validity():
    ds = generate_synthetic_dataset(num_stores=4, num_skus=5, num_days=120, seed=7)
    assert len(ds.stores_df) == 4
    assert len(ds.skus_df) == 5
    assert len(ds.sales_df) == 4 * 5 * 120
    assert len(ds.inventory_df) == 4 * 5
    assert (ds.sales_df["sales"] >= 0).all()
    assert (ds.sales_df["price"] > 0).all()
    assert (ds.inventory_df["on_hand"] >= 0).all()
    assert set(ds.warehouse_stock.keys()) == set(ds.skus_df["sku_id"])


def test_csv_roundtrip_preserves_series():
    ds = generate_synthetic_dataset(num_stores=3, num_skus=3, num_days=60, seed=11)
    csv_bytes = generate_csv_template_bytes(ds)
    loaded, warnings = load_from_csv_bytes(csv_bytes, filename="roundtrip.csv")
    assert len(loaded.stores_df) == 3
    assert len(loaded.skus_df) == 3
    assert len(loaded.sales_df) == 3 * 3 * 60
    assert loaded.source == "csv:roundtrip.csv"
    assert warnings == []


def test_csv_loader_minimal_columns_and_gap_filling():
    minimal_csv = "\n".join(
        [
            "date,store_id,sku_id,sales",
            *[
                f"2026-01-{day:02d},S1,K1,{10 + (day % 5)}"
                for day in range(1, 22)
                if day != 10  # deliberate calendar gap
            ],
        ]
    ).encode("utf-8")

    ds, warnings = load_from_csv_bytes(minimal_csv, filename="minimal.csv")
    assert len(ds.stores_df) == 1
    assert len(ds.skus_df) == 1
    assert len(ds.sales_df) == 21
    assert any("missing calendar day" in w.lower() for w in warnings)
    assert any("on_hand" in w.lower() for w in warnings)


def test_csv_loader_rejects_missing_required_columns():
    bad_csv = b"date,store_id,units\n2026-01-01,S1,12\n"
    with pytest.raises(ValueError, match="Missing required CSV columns"):
        load_from_csv_bytes(bad_csv, filename="bad.csv")


def test_csv_loader_rejects_empty_file():
    with pytest.raises(ValueError, match="empty"):
        load_from_csv_bytes(b"   ", filename="empty.csv")
