import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Play,
  RotateCcw,
  Truck,
  Warehouse,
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
import { api } from "../api/client";
import type { RebalancingRequest, RebalancingResponse } from "../types/api";
import { KpiCard } from "./KpiCard";
import { NetworkMap } from "./NetworkMap";

interface RebalancingTabProps {
  initialData: RebalancingResponse | null;
  onUpdated: (res: RebalancingResponse) => Promise<void>;
}

const fmtCurrency = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);

export function RebalancingTab({
  initialData,
  onUpdated,
}: RebalancingTabProps) {
  const [params, setParams] = useState<RebalancingRequest>({
    transfer_base_cost: 1.5,
    transfer_per_km_cost: 0.03,
    warehouse_ship_cost: 0.8,
    min_donor_cover_days: 10.0,
    max_transfer_units: 500,
  });
  const [data, setData] = useState<RebalancingResponse | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSolve = async () => {
    setLoading(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.solveRebalancing(params);
      setData(res);
      await onUpdated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to solve LP.");
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    setApplying(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.applyRebalancing();
      setData(res);
      await onUpdated(res);
      setBanner(
        "Executed LP rebalancing transfers against live store & warehouse inventory across the entire dashboard."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply plan.");
    } finally {
      setApplying(false);
    }
  };

  const handleReset = async () => {
    setApplying(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.resetRebalancing();
      setData(res);
      await onUpdated(res);
      setBanner("Restored original pre-rebalancing inventory snapshot.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset inventory.");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Multi-Store Network Rebalancing (SciPy HiGHS LP)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Optimize central warehouse allocations & lateral transfers, inspect the geo-flow map, and apply transfers to live inventory.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleSolve}
            disabled={loading || applying}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            Optimize Network
          </button>

          <button
            onClick={handleApply}
            disabled={applying || !data || data.routes.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-40 cursor-pointer shadow-xs"
          >
            {applying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            Apply Plan to Live Stock
          </button>

          {data?.rebalancing_applied && (
            <button
              onClick={handleReset}
              disabled={applying}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Original Stock
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {banner}
        </div>
      )}

      {/* LP Cost & Donor Controls */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <label className="block text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Transfer Base Cost ($)
            </span>
            <input
              type="number"
              step="0.1"
              min={0}
              value={params.transfer_base_cost}
              onChange={(e) =>
                setParams({
                  ...params,
                  transfer_base_cost: Number(e.target.value),
                })
              }
              className="mt-1 w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-3 py-1.5 text-sm tabular-nums"
            />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Freight Rate ($ / km / unit)
            </span>
            <input
              type="number"
              step="0.005"
              min={0}
              value={params.transfer_per_km_cost}
              onChange={(e) =>
                setParams({
                  ...params,
                  transfer_per_km_cost: Number(e.target.value),
                })
              }
              className="mt-1 w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-3 py-1.5 text-sm tabular-nums"
            />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Warehouse Ship Cost ($)
            </span>
            <input
              type="number"
              step="0.1"
              min={0}
              value={params.warehouse_ship_cost}
              onChange={(e) =>
                setParams({
                  ...params,
                  warehouse_ship_cost: Number(e.target.value),
                })
              }
              className="mt-1 w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-3 py-1.5 text-sm tabular-nums"
            />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Min Donor Cover (Days)
            </span>
            <input
              type="number"
              step="1"
              min={0}
              value={params.min_donor_cover_days}
              onChange={(e) =>
                setParams({
                  ...params,
                  min_donor_cover_days: Number(e.target.value),
                })
              }
              className="mt-1 w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-3 py-1.5 text-sm tabular-nums"
            />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Max Units / Route
            </span>
            <input
              type="number"
              step="25"
              min={10}
              value={params.max_transfer_units}
              onChange={(e) =>
                setParams({
                  ...params,
                  max_transfer_units: Number(e.target.value),
                })
              }
              className="mt-1 w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-3 py-1.5 text-sm tabular-nums"
            />
          </label>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              title="Net Rebalancing Savings"
              value={fmtCurrency(data.kpis.net_savings)}
              subtitle={`Avoided ${fmtCurrency(data.kpis.avoided_stockout_cost)} − Freight ${fmtCurrency(data.kpis.total_transfer_cost)}`}
              accent="emerald"
            />
            <KpiCard
              title="Total Units Reallocated"
              value={data.kpis.total_units_moved.toLocaleString()}
              subtitle={`${data.kpis.warehouse_units_moved.toLocaleString()} warehouse · ${data.kpis.lateral_units_moved.toLocaleString()} lateral`}
              accent="indigo"
            />
            <KpiCard
              title="Optimal Routes"
              value={`${data.kpis.total_routes}`}
              subtitle={`${data.kpis.warehouse_routes} DC shipments · ${data.kpis.lateral_routes} store-to-store`}
              accent="amber"
            />
            <KpiCard
              title="At-Risk SKUs Eliminated"
              value={`${data.kpis.risk_skus_before} → ${data.kpis.risk_skus_after}`}
              delta={{
                label:
                  data.kpis.risk_skus_after === 0
                    ? "Resolved"
                    : `${data.kpis.risk_skus_before - data.kpis.risk_skus_after} resolved`,
                tone: "good",
              }}
              accent="rose"
            />
          </div>

          {/* Interactive SVG Geo-Network Flow Map + Store Cover Comparison */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-7">
              <NetworkMap nodes={data.nodes} routes={data.routes} />
            </div>

            <div className="xl:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
              <div className="mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Store Avg Cover: Before vs. After
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Balances excess donor stock toward under-stocked locations
                </p>
              </div>
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.store_comparison}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                    <XAxis dataKey="store_id" tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      tickFormatter={(v) => `${v}d`}
                    />
                    <Tooltip
                      formatter={(v: number) => `${v} days`}
                      contentStyle={{
                        borderRadius: "8px",
                        borderColor: "#cbd5e1",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar
                      dataKey="before_avg_cover_days"
                      name="Before"
                      fill="#94a3b8"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="after_avg_cover_days"
                      name="After"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Optimal Routes Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Optimal Allocation & Transfer Schedule
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sorted by highest net economic value ({data.routes.length} active routes)
              </p>
            </div>

            {data.routes.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No additional transfers required — network stock is balanced under current parameters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5">Route</th>
                      <th className="px-4 py-2.5">SKU</th>
                      <th className="px-4 py-2.5 text-right">Units</th>
                      <th className="px-4 py-2.5 text-right">Distance</th>
                      <th className="px-4 py-2.5 text-right">Freight Cost</th>
                      <th className="px-4 py-2.5 text-right">Avoided Stockout</th>
                      <th className="px-4 py-2.5 text-right">Net Savings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {data.routes.map((r, idx) => (
                      <tr
                        key={`${r.source_id}-${r.dest_id}-${r.sku_id}-${idx}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-2.5">
                          {r.source_type === "warehouse" ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-medium text-[10px]">
                              <Warehouse className="w-3 h-3" /> Warehouse
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-medium text-[10px]">
                              <Truck className="w-3 h-3" /> Lateral
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {r.source_name}{" "}
                          <ArrowRight className="w-3 h-3 inline mx-1 text-slate-400" />{" "}
                          {r.dest_name}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                          <span className="text-slate-400 mr-1">{r.sku_id}</span>
                          {r.sku_name}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-slate-900 dark:text-white">
                          {r.units.toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {r.distance_km > 0 ? `${r.distance_km} km` : "DC Hub"}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          ${r.transfer_cost.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-200">
                          ${r.avoided_stockout_cost.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                          +${r.net_savings.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
