export type TabId =
  | "overview"
  | "forecast"
  | "inventory"
  | "replenishment"
  | "rebalancing"
  | "simulator"
  | "data";

export interface FilterOption {
  id: string;
  name: string;
  meta: string;
}

export interface DatasetSummary {
  source: string;
  seed: number;
  num_stores: number;
  num_skus: number;
  num_days: number;
  total_rows: number;
  date_start: string;
  date_end: string;
  total_revenue: number;
  total_units_sold: number;
  warnings: string[];
}

export interface ModelMetric {
  model_name: string;
  model_id: string;
  wape: number;
  mae: number;
  rmse: number;
  bias: number;
  coverage_80: number | null;
  pinball_p50: number | null;
}

export interface HeatmapCell {
  store_id: string;
  store_name: string;
  category: string;
  avg_days_of_cover: number;
  stockout_risk_count: number;
  overstock_count: number;
  status: "STOCKOUT_RISK" | "OVERSTOCK" | "HEALTHY";
}

export interface ExecutiveInsight {
  id: string;
  severity: "critical" | "opportunity" | "info";
  category: string;
  title: string;
  detail: string;
  impact_label: string;
  action_tab: TabId;
  store_id: string;
  sku_id: string;
}

export interface PolicyItem {
  store_id: string;
  store_name: string;
  region: string;
  sku_id: string;
  sku_name: string;
  category: string;
  abc: string;
  xyz: string;
  abc_xyz: string;
  on_hand: number;
  on_order: number;
  inventory_position: number;
  mean_daily_demand: number;
  demand_std: number;
  lead_time_days: number;
  lead_time_std: number;
  service_level: number;
  z_score: number;
  sigma_lt: number;
  safety_stock: number;
  rop: number;
  eoq: number;
  review_period_days: number;
  order_up_to_level: number;
  periodic_order_qty: number;
  newsvendor_cr: number;
  recommended_order_qty: number;
  days_of_cover: number;
  status: "STOCKOUT_RISK" | "OVERSTOCK" | "HEALTHY";
  perishable: boolean;
  shelf_life_days: number | null;
  spoilage_risk: boolean;
  at_risk_spoilage_units: number;
  spoilage_value: number;
  unit_cost: number;
  unit_price: number;
  holding_cost_rate: number;
  ordering_cost: number;
  stockout_cost_per_unit: number;
  inventory_value: number;
  annual_holding_cost: number;
  annual_ordering_cost: number;
  annual_stockout_cost: number;
  total_annual_cost: number;
  naive_holding_cost: number;
  naive_ordering_cost: number;
  naive_stockout_cost: number;
  naive_annual_cost: number;
  annual_savings_vs_naive: number;
  expected_fill_rate: number;
}

export interface OverviewResponse {
  kpis: {
    total_series: number;
    stockout_risk_count: number;
    overstock_count: number;
    healthy_count: number;
    spoilage_risk_count: number;
    total_spoilage_value: number;
    total_inventory_value: number;
    total_annual_holding_cost: number;
    total_annual_ordering_cost: number;
    total_annual_stockout_cost: number;
    total_annual_cost: number;
    naive_annual_cost: number;
    annual_savings_vs_naive: number;
    avg_fill_rate_pct: number;
    total_recommended_order_units: number;
    avg_safety_stock_units: number;
    best_model_name: string;
    best_model_wape: number;
    coverage_80: number | null;
    rebalancing_net_savings: number;
  };
  rebalancing_summary: {
    total_routes: number;
    warehouse_routes: number;
    lateral_routes: number;
    total_units_moved: number;
    net_savings: number;
    risk_skus_before: number;
    risk_skus_after: number;
  };
  rebalancing_applied: boolean;
  heatmap: HeatmapCell[];
  top_stockout_risks: PolicyItem[];
  cost_comparison: Array<{
    category: string;
    naive: number;
    optimized: number;
  }>;
  model_benchmark: ModelMetric[];
  insights: ExecutiveInsight[];
  stores: FilterOption[];
  skus: FilterOption[];
  dataset_summary: DatasetSummary;
}

export interface ForecastPoint {
  date: string;
  phase: "history" | "backtest" | "forecast";
  actual: number | null;
  promo: number;
  pred_seasonal_naive: number | null;
  pred_ridge: number | null;
  pred_hist_gbt: number | null;
  pred_ensemble: number | null;
  forecast: number | null;
  p10: number | null;
  p50: number | null;
  p90: number | null;
  ci_width: number | null;
}

export interface ForecastResponse {
  store_id: string;
  sku_id: string;
  best_model: string;
  horizon_days: number;
  backtest_days: number;
  ensemble_weight: number;
  conformal_delta: number;
  series: ForecastPoint[];
  model_metrics: ModelMetric[];
  feature_importances: Array<{
    feature: string;
    importance_pct: number;
  }>;
  weekly_seasonality: Array<{
    day: string;
    index: number;
    avg_sales: number;
  }>;
  promo_lift_pct: number;
  anomalies: Array<{
    date: string;
    sales: number;
    expected: number;
    z_score: number;
    type: "SPIKE" | "DROP";
    promo: number;
  }>;
  series_accuracy: Array<{
    store_id: string;
    store_name: string;
    sku_id: string;
    sku_name: string;
    mean_daily_actual: number;
    wape: number;
    mae: number;
    coverage_80: number | null;
  }>;
}

export interface AbcXyzCell {
  code: string;
  abc: string;
  xyz: string;
  count: number;
  revenue_share_pct: number;
  avg_service_level: number;
  stockout_risk_count: number;
  total_value: number;
}

export interface InventoryResponse {
  kpis: OverviewResponse["kpis"];
  abc_xyz_matrix: AbcXyzCell[];
  policies: PolicyItem[];
}

export interface BudgetOptimizeResponse {
  summary: {
    max_budget: number | null;
    unconstrained_spend: number;
    total_po_spend: number;
    budget_utilization_pct: number;
    total_units_funded: number;
    total_units_requested: number;
    total_avoided_stockout_value: number;
    portfolio_roi: number;
    orders_funded: number;
    total_candidates: number;
  };
  orders: Array<{
    priority_rank: number;
    store_id: string;
    store_name: string;
    sku_id: string;
    sku_name: string;
    category: string;
    abc_xyz: string;
    status: string;
    days_of_cover: number;
    unit_cost: number;
    requested_qty: number;
    allocated_qty: number;
    fill_pct: number;
    po_cost: number;
    avoided_stockout_value: number;
    roi_multiple: number;
  }>;
  by_category: Array<{
    category: string;
    po_spend: number;
    avoided_value: number;
    units: number;
  }>;
}

export interface RebalancingRequest {
  transfer_base_cost: number;
  transfer_per_km_cost: number;
  warehouse_ship_cost: number;
  min_donor_cover_days: number;
  max_transfer_units: number;
}

export interface RebalancingRoute {
  source_id: string;
  source_name: string;
  source_type: "warehouse" | "store";
  dest_id: string;
  dest_name: string;
  sku_id: string;
  sku_name: string;
  units: number;
  distance_km: number;
  transfer_cost: number;
  avoided_stockout_cost: number;
  net_savings: number;
}

export interface NetworkNode {
  id: string;
  name: string;
  node_type: "warehouse" | "store";
  region: string;
  lat: number;
  lon: number;
  before_units: number;
  after_units: number;
  before_avg_cover_days: number;
  after_avg_cover_days: number;
  before_risk_skus: number;
  after_risk_skus: number;
}

export interface RebalancingResponse {
  kpis: {
    total_routes: number;
    warehouse_routes: number;
    lateral_routes: number;
    total_units_moved: number;
    warehouse_units_moved: number;
    lateral_units_moved: number;
    total_transfer_cost: number;
    avoided_stockout_cost: number;
    net_savings: number;
    risk_skus_before: number;
    risk_skus_after: number;
  };
  routes: RebalancingRoute[];
  store_comparison: Array<{
    store_id: string;
    store_name: string;
    before_units: number;
    after_units: number;
    before_avg_cover_days: number;
    after_avg_cover_days: number;
    before_risk_skus: number;
    after_risk_skus: number;
  }>;
  nodes: NetworkNode[];
  warehouse_stock: Record<string, number>;
  rebalancing_applied: boolean;
}

export interface SimulationRequest {
  store_id: string;
  sku_id: string;
  service_level: number;
  lead_time_multiplier: number;
  lead_time_std_days: number | null;
  demand_shock_pct: number;
  promo_uplift_pct: number;
  holding_cost_rate: number | null;
  stockout_cost_multiplier: number;
  ordering_cost: number | null;
  horizon_days: number;
  random_seed: number;
  n_replications?: number;
}

export interface SimulationKpis {
  total_annual_cost: number;
  holding_cost: number;
  ordering_cost: number;
  stockout_cost: number;
  avg_safety_stock: number;
  working_capital: number;
  fill_rate_pct: number;
  at_risk_count: number;
  recommended_order_units: number;
}

export interface SimulationResponse {
  scope: {
    store_id: string;
    sku_id: string;
    series_count: number;
  };
  baseline_kpis: SimulationKpis;
  what_if_kpis: SimulationKpis;
  deltas: {
    total_annual_cost: number;
    holding_cost: number;
    ordering_cost: number;
    stockout_cost: number;
    avg_safety_stock: number;
    working_capital: number;
    fill_rate_pct: number;
    at_risk_count: number;
  };
  optimal_service_level: number;
  optimal_service_level_pct: number;
  frontier: Array<{
    service_level: number;
    service_level_pct: number;
    holding_cost: number;
    ordering_cost: number;
    stockout_cost: number;
    total_cost: number;
    avg_safety_stock: number;
  }>;
  trajectory: Array<{
    day: number;
    date: string;
    demand: number;
    baseline_on_hand: number;
    optimized_on_hand: number;
    opt_p10: number;
    opt_p50: number;
    opt_p90: number;
    ci_width: number;
    rop: number;
    safety_stock: number;
    baseline_stockout: number;
    optimized_stockout: number;
    order_received: number;
  }>;
  monte_carlo_summary: {
    replications: number;
    baseline_stockout_prob_pct: number;
    what_if_stockout_prob_pct: number;
    baseline_cvar_95_units: number;
    what_if_cvar_95_units: number;
    baseline_expected_lost_sales_usd: number;
    what_if_expected_lost_sales_usd: number;
    distribution_bins: Array<{
      bucket: string;
      count: number;
    }>;
  };
}
