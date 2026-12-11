import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  DollarSign,
  Info,
  PackageCheck,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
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
import type { OverviewResponse, PolicyItem, TabId } from "../types/api";
import { KpiCard } from "./KpiCard";

interface OverviewTabProps {
  data: OverviewResponse;
  onJumpToSeries: (tab: TabId, storeId: string, skuId: string) => void;
  onSelectTab: (tab: TabId) => void;
  onInspectPolicy: (policy: PolicyItem) => void;
}

const fmtCurrency = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);

export function OverviewTab({
  data,
  onJumpToSeries,
  onSelectTab,
  onInspectPolicy,
}: OverviewTabProps) {
  const {
    kpis,
    rebalancing_summary,
    rebalancing_applied,
    heatmap,
    top_stockout_risks,
    cost_comparison,
    insights,
  } = data;

  const stores = Array.from(
    new Map(heatmap.map((h) => [h.store_id, h.store_name])).entries()
  );
  const categories = Array.from(new Set(heatmap.map((h) => h.category)));
  const cellMap = new Map(
    heatmap.map((h) => [`${h.store_id}__${h.category}`, h])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Executive Supply Chain Control Tower
            </h2>
            {rebalancing_applied && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" /> Rebalancing Applied Live
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Conformal ML demand forecasts, stochastic (s, Q) & (R, S) policies, and HiGHS LP network optimization.
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 tabular-nums">
          Winner: <strong className="text-slate-900 dark:text-white">{kpis.best_model_name}</strong>{" "}
          ({kpis.best_model_wape}% WAPE
          {kpis.coverage_80 !== null ? `, ${kpis.coverage_80}% cov` : ""})
        </div>
      </div>

      {/* 5 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <KpiCard
          title="Portfolio Inventory"
          value={fmtCurrency(kpis.total_inventory_value)}
          subtitle={`${kpis.total_series} active Store × SKU nodes`}
          icon={<PackageCheck className="w-4 h-4" />}
          accent="indigo"
        />
        <KpiCard
          title="Stockout Risk Nodes"
          value={`${kpis.stockout_risk_count}`}
          delta={{
            label: `${rebalancing_summary.risk_skus_after} after LP`,
            tone: rebalancing_summary.risk_skus_after === 0 ? "good" : "neutral",
          }}
          subtitle={`${kpis.total_recommended_order_units.toLocaleString()} units rec. order`}
          icon={<ShieldAlert className="w-4 h-4 text-rose-500" />}
          accent="rose"
        />
        <KpiCard
          title="Policy Savings / Yr"
          value={fmtCurrency(kpis.annual_savings_vs_naive)}
          delta={{
            label: `${kpis.avg_fill_rate_pct}% fill`,
            tone: "good",
          }}
          subtitle="Optimized (s, Q) vs. 14-day heuristic"
          icon={<DollarSign className="w-4 h-4 text-emerald-600" />}
          accent="emerald"
        />
        <KpiCard
          title="Forecast WAPE"
          value={`${kpis.best_model_wape}%`}
          subtitle={
            kpis.coverage_80 !== null
              ? `Conformal 80% coverage: ${kpis.coverage_80}%`
              : "28-day temporal backtest"
          }
          icon={<TrendingUp className="w-4 h-4 text-indigo-600" />}
          accent="indigo"
        />
        <KpiCard
          title="LP Rebalancing Gain"
          value={fmtCurrency(kpis.rebalancing_net_savings)}
          subtitle={`${rebalancing_summary.total_routes} routes (${rebalancing_summary.total_units_moved.toLocaleString()} units)`}
          icon={<Sparkles className="w-4 h-4 text-amber-500" />}
          accent="amber"
        />
      </div>

      {/* Executive Intelligence Feed */}
      {insights.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Executive Intelligence Feed
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Prioritized actions derived directly from forecasting residuals, LP duals, and spoilage signals
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {insights.map((ins) => {
              const sevStyle =
                ins.severity === "critical"
                  ? "border-rose-200/80 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20"
                  : ins.severity === "opportunity"
                  ? "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20"
                  : "border-indigo-200/80 bg-indigo-50/40 dark:border-indigo-900/60 dark:bg-indigo-950/20";
              const pillStyle =
                ins.severity === "critical"
                  ? "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200"
                  : ins.severity === "opportunity"
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                  : "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200";

              return (
                <div
                  key={ins.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${sevStyle}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        {ins.severity === "critical" ? (
                          <AlertTriangle className="w-3 h-3 text-rose-500" />
                        ) : ins.severity === "opportunity" ? (
                          <Sparkles className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Info className="w-3 h-3 text-indigo-500" />
                        )}
                        {ins.category}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${pillStyle}`}
                      >
                        {ins.impact_label}
                      </span>
                    </div>
                    <div className="mt-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      {ins.title}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {ins.detail}
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <button
                      onClick={() => {
                        if (ins.store_id !== "ALL" || ins.sku_id !== "ALL") {
                          onJumpToSeries(ins.action_tab, ins.store_id, ins.sku_id);
                        } else {
                          onSelectTab(ins.action_tab);
                        }
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                    >
                      Take Action <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Heatmap + Annual Cost Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Store × Category Inventory Health Heatmap
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Average days of cover and stockout risk flags across regions
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Risk
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Healthy
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Overstock
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-separate border-spacing-1.5">
              <thead>
                <tr>
                  <th className="text-left font-medium text-slate-500 dark:text-slate-400 py-1 px-2">
                    Store
                  </th>
                  {categories.map((cat) => (
                    <th
                      key={cat}
                      className="text-center font-medium text-slate-500 dark:text-slate-400 py-1 px-2"
                    >
                      {cat}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stores.map(([sId, sName]) => (
                  <tr key={sId}>
                    <td className="font-medium text-slate-700 dark:text-slate-200 py-1.5 px-2 whitespace-nowrap">
                      <span className="text-slate-400 mr-1.5 tabular-nums">
                        {sId}
                      </span>
                      {sName}
                    </td>
                    {categories.map((cat) => {
                      const cell = cellMap.get(`${sId}__${cat}`);
                      if (!cell) {
                        return (
                          <td
                            key={cat}
                            className="bg-slate-50 dark:bg-slate-800 rounded-md text-center text-slate-300 py-2"
                          >
                            —
                          </td>
                        );
                      }
                      const badge =
                        cell.status === "STOCKOUT_RISK"
                          ? "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800"
                          : cell.status === "OVERSTOCK"
                          ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800"
                          : "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800";
                      return (
                        <td
                          key={cat}
                          onClick={() => onJumpToSeries("forecast", sId, "ALL")}
                          className={`rounded-lg border px-2 py-2 text-center tabular-nums cursor-pointer hover:opacity-85 transition-opacity ${badge}`}
                          title={`${sName} · ${cat}: Click to view store forecast`}
                        >
                          <div className="font-bold">
                            {cell.avg_days_of_cover}d
                          </div>
                          <div className="text-[10px] opacity-80">
                            {cell.stockout_risk_count > 0
                              ? `${cell.stockout_risk_count} risk`
                              : cell.overstock_count > 0
                              ? `${cell.overstock_count} excess`
                              : "balanced"}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 flex flex-col">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Annual Cost Breakdown: Naive vs. Optimized
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Exact expected yearly holding, ordering, and stockout penalties
            </p>
          </div>
          <div className="h-[270px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={cost_comparison}
                margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: "#64748b" }} />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
                />
                <Tooltip
                  formatter={(value: number) => fmtCurrency(value)}
                  contentStyle={{
                    borderRadius: "8px",
                    borderColor: "#cbd5e1",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="naive"
                  name="Naive 14d Heuristic"
                  fill="#94a3b8"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="optimized"
                  name="Optimized (s, Q)"
                  fill="#4f46e5"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Stockout Risks Action Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Priority Stockout Risk Alerts
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click any row to inspect full (s, Q) vs. (R, S) math breakdown, or jump straight to Forecast / Simulator
              </p>
            </div>
          </div>
        </div>

        {top_stockout_risks.length === 0 ? (
          <div className="p-8 text-center text-sm text-emerald-700 dark:text-emerald-300 font-medium">
            Zero store-SKUs are currently below their reorder point.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Store</th>
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-4 py-2.5">Class</th>
                  <th className="px-4 py-2.5 text-right">On Hand</th>
                  <th className="px-4 py-2.5 text-right">ROP</th>
                  <th className="px-4 py-2.5 text-right">Cover</th>
                  <th className="px-4 py-2.5 text-right">Rec. Order</th>
                  <th className="px-4 py-2.5 text-right">Quick Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {top_stockout_risks.map((row) => (
                  <tr
                    key={`${row.store_id}-${row.sku_id}`}
                    onClick={() => onInspectPolicy(row)}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-100">
                      <span className="text-slate-400 mr-1">{row.store_id}</span>
                      {row.store_name}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                      <span className="text-slate-400 mr-1">{row.sku_id}</span>
                      {row.sku_name}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                        {row.abc_xyz}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-rose-600 dark:text-rose-400">
                      {row.on_hand}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-300">
                      {row.rop}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-rose-600 dark:text-rose-400">
                      {row.days_of_cover}d
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-indigo-700 dark:text-indigo-300">
                      +{row.recommended_order_qty}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() =>
                          onJumpToSeries("forecast", row.store_id, row.sku_id)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Forecast <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() =>
                          onJumpToSeries("simulator", row.store_id, row.sku_id)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3 h-3" /> Simulate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
