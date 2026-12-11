import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, ShieldCheck, ShoppingCart, Sparkles } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import type { BudgetOptimizeResponse } from "../types/api";
import { KpiCard } from "./KpiCard";

const fmtCurrency = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);

export function ReplenishmentTab() {
  const [useCap, setUseCap] = useState(true);
  const [budgetCap, setBudgetCap] = useState(12000);
  const [data, setData] = useState<BudgetOptimizeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [approvedKeys, setApprovedKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .optimizePoBudget(useCap ? budgetCap : null)
        .then((res) => {
          if (!active) return;
          setData(res);
          // Pre-check funded orders
          setApprovedKeys(
            new Set(
              res.orders
                .filter((o) => o.allocated_qty > 0)
                .map((o) => `${o.store_id}__${o.sku_id}`)
            )
          );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [useCap, budgetCap]);

  const approvedOrders = useMemo(() => {
    if (!data) return [];
    return data.orders.filter(
      (o) => o.allocated_qty > 0 && approvedKeys.has(`${o.store_id}__${o.sku_id}`)
    );
  }, [data, approvedKeys]);

  const toggleKey = (key: string) => {
    setApprovedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const exportCsv = () => {
    const headers = [
      "priority_rank",
      "store_id",
      "store_name",
      "sku_id",
      "sku_name",
      "abc_xyz",
      "allocated_qty",
      "unit_cost",
      "po_cost",
      "avoided_stockout_value",
      "roi_multiple",
    ];
    const rows = approvedOrders.map((o) =>
      headers
        .map((h) => JSON.stringify(o[h as keyof typeof o] ?? ""))
        .join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "approved_purchase_orders.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(approvedOrders, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "approved_purchase_orders.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const maxSlider = Math.max(
    5000,
    Math.ceil((data?.summary.unconstrained_spend ?? 50000) / 1000) * 1000
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Capital-Constrained PO Optimizer (HiGHS LP)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Allocates limited procurement cash across replenishment orders to maximize avoided stockout value per dollar spent.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={exportCsv}
            disabled={approvedOrders.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export PO CSV ({approvedOrders.length})
          </button>
          <button
            onClick={exportJson}
            disabled={approvedOrders.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            Export JSON
          </button>
        </div>
      </div>

      {/* Budget Cap Control */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 flex flex-wrap items-center gap-6">
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
          <input
            type="checkbox"
            checked={useCap}
            onChange={(e) => setUseCap(e.target.checked)}
            className="w-4 h-4 accent-indigo-600"
          />
          Enforce Procurement Budget Cap
        </label>

        {useCap ? (
          <div className="flex-1 min-w-[260px]">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-500 dark:text-slate-400">
                Available PO Budget
              </span>
              <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {fmtCurrency(budgetCap)}{" "}
                <span className="font-normal text-slate-400">
                  (Unconstrained need:{" "}
                  {fmtCurrency(data?.summary.unconstrained_spend ?? 0)})
                </span>
              </span>
            </div>
            <input
              type="range"
              min={1000}
              max={maxSlider}
              step={500}
              value={Math.min(budgetCap, maxSlider)}
              onChange={(e) => setBudgetCap(Number(e.target.value))}
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>
        ) : (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Funding 100% of recommended replenishment orders (
            {fmtCurrency(data?.summary.unconstrained_spend ?? 0)})
          </span>
        )}

        {loading && (
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600 ml-auto" />
        )}
      </div>

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              title="Allocated PO Spend"
              value={fmtCurrency(data.summary.total_po_spend)}
              subtitle={`${data.summary.budget_utilization_pct}% budget utilization`}
              icon={<ShoppingCart className="w-4 h-4" />}
              accent="indigo"
            />
            <KpiCard
              title="Avoided Stockout Value"
              value={fmtCurrency(data.summary.total_avoided_stockout_value)}
              subtitle={`${data.summary.total_units_funded.toLocaleString()} / ${data.summary.total_units_requested.toLocaleString()} units funded`}
              icon={<ShieldCheck className="w-4 h-4 text-emerald-600" />}
              accent="emerald"
            />
            <KpiCard
              title="Portfolio Cash ROI"
              value={`${data.summary.portfolio_roi}×`}
              subtitle="Avoided stockout $ per $1 procurement spend"
              icon={<Sparkles className="w-4 h-4 text-amber-500" />}
              accent="amber"
            />
            <KpiCard
              title="Orders Funded"
              value={`${data.summary.orders_funded} / ${data.summary.total_candidates}`}
              subtitle={`${approvedOrders.length} checked for export`}
              accent="rose"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Category Capital Allocation vs. Avoided Risk
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                LP prioritizes high-margin / high-penalty categories first
              </p>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.by_category}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                    <XAxis dataKey="category" tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(v: number) => fmtCurrency(v)}
                      contentStyle={{
                        borderRadius: "8px",
                        borderColor: "#cbd5e1",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar
                      dataKey="po_spend"
                      name="PO Spend"
                      fill="#4f46e5"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="avoided_value"
                      name="Avoided Stockout"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Prioritized Purchase Order Queue
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ranked by avoided stockout ROI per dollar
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[320px]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px] sticky top-0">
                    <tr>
                      <th className="px-3 py-2.5">Approve</th>
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Store · SKU</th>
                      <th className="px-3 py-2.5 text-right">Alloc / Req</th>
                      <th className="px-3 py-2.5 text-right">PO Cost</th>
                      <th className="px-3 py-2.5 text-right">Avoided $</th>
                      <th className="px-4 py-2.5 text-right">ROI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {data.orders.map((o) => {
                      const key = `${o.store_id}__${o.sku_id}`;
                      const checked = approvedKeys.has(key);
                      return (
                        <tr
                          key={key}
                          className={
                            o.allocated_qty === 0 ? "opacity-50" : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          }
                        >
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              disabled={o.allocated_qty === 0}
                              checked={checked}
                              onChange={() => toggleKey(key)}
                              className="w-3.5 h-3.5 accent-indigo-600 cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-slate-400">
                            {o.priority_rank}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-slate-800 dark:text-slate-100">
                              {o.store_name} · {o.sku_name}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {o.abc_xyz} · {o.days_of_cover}d cover
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-slate-800 dark:text-slate-100">
                            {o.allocated_qty}{" "}
                            <span className="text-slate-400 font-normal">
                              / {o.requested_qty}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-300">
                            ${o.po_cost.toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5 text-right text-emerald-700 dark:text-emerald-400 font-medium">
                            ${o.avoided_stockout_value.toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-indigo-700 dark:text-indigo-300">
                            {o.roi_multiple}×
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
