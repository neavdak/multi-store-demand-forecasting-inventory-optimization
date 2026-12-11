"""Data structures for multi-store retail datasets."""

from dataclasses import dataclass, field
import pandas as pd


@dataclass
class RetailDataset:
    """Canonical container for multi-store retail sales and inventory state."""

    sales_df: pd.DataFrame
    stores_df: pd.DataFrame
    skus_df: pd.DataFrame
    inventory_df: pd.DataFrame
    warehouse_stock: dict[str, int]
    source: str = "synthetic"
    seed: int = 42
    warnings: list[str] = field(default_factory=list)
