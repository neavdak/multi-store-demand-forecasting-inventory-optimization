import type {
  BudgetOptimizeResponse,
  DatasetSummary,
  ForecastResponse,
  InventoryResponse,
  OverviewResponse,
  RebalancingRequest,
  RebalancingResponse,
  SimulationRequest,
  SimulationResponse,
} from "../types/api";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        msg = String(body.detail);
      }
    } catch {
      // ignore non-json body
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getOverview: () => requestJson<OverviewResponse>("/api/overview"),

  getForecast: (
    storeId: string,
    skuId: string,
    opts?: {
      horizonDays?: number;
      promoStartDay?: number | null;
      promoDays?: number;
      promoDiscountPct?: number;
    }
  ) => {
    const qs = new URLSearchParams({
      store_id: storeId,
      sku_id: skuId,
      horizon_days: String(opts?.horizonDays ?? 28),
    });
    if (opts?.promoStartDay && opts.promoDays && opts.promoDays > 0) {
      qs.set("promo_start_day", String(opts.promoStartDay));
      qs.set("promo_days", String(opts.promoDays));
      qs.set("promo_discount_pct", String(opts.promoDiscountPct ?? 0.2));
    }
    return requestJson<ForecastResponse>(`/api/forecast?${qs.toString()}`);
  },

  getInventory: (params?: {
    storeId?: string;
    skuId?: string;
    abcXyz?: string;
    status?: string;
  }) => {
    const qs = new URLSearchParams({
      store_id: params?.storeId || "ALL",
      sku_id: params?.skuId || "ALL",
      abc_xyz: params?.abcXyz || "ALL",
      status: params?.status || "ALL",
    });
    return requestJson<InventoryResponse>(`/api/inventory?${qs.toString()}`);
  },

  optimizePoBudget: (maxBudget: number | null) =>
    requestJson<BudgetOptimizeResponse>("/api/inventory/budget-optimize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ max_budget: maxBudget }),
    }),

  solveRebalancing: (body: RebalancingRequest) =>
    requestJson<RebalancingResponse>("/api/rebalancing/solve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  applyRebalancing: () =>
    requestJson<RebalancingResponse>("/api/rebalancing/apply", {
      method: "POST",
    }),

  resetRebalancing: () =>
    requestJson<RebalancingResponse>("/api/rebalancing/reset", {
      method: "POST",
    }),

  runSimulation: (body: SimulationRequest) =>
    requestJson<SimulationResponse>("/api/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  generateDataset: (body: {
    num_stores: number;
    num_skus: number;
    num_days: number;
    seed: number;
  }) =>
    requestJson<DatasetSummary>("/api/data/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  uploadCsv: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return requestJson<DatasetSummary>("/api/data/upload", {
      method: "POST",
      body: form,
    });
  },

  getTemplateUrl: () => "/api/data/template",
  getMarkdownReportUrl: () => "/api/report/markdown",
};
