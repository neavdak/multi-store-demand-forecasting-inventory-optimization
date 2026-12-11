import { useEffect, useState } from "react";
import { Loader2, Pin, Play, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import type {
  FilterOption,
  SimulationRequest,
  SimulationResponse,
} from "../types/api";
import { KpiCard } from "./KpiCard";

interface SimulatorTabProps {
  stores: FilterOption[];
  skus: FilterOption[];
  selectedStore: string;
  selectedSku: string;
  onChangeStore: (id: string) => void;
  onChangeSku: (id: string) => void;
}

interface PinnedScenario {
  id: string;
  name: string;
  serviceLevelPct: number;
  demandShockPct: number;
  leadTimeMult: number;
  totalAnnualCost: number;
  holdingCost: number;
  stockoutCost: number;
  workingCapital: number;
  fillRatePct: number;
  stockoutProbPct: number;
}

const DEFAULT_SIM: Omit<SimulationRequest, "store_id" | "sku_id"> = {
  service_level: 0.95,
  lead_time_multiplier: 1.0,
  lead_time_std_days: 1.2,
  demand_shock_pct: 0,
  promo_uplift_pct: 0,
  holding_cost_rate: 0.24,
  stockout_cost_multiplier: 1.0,
  ordering_cost: 48,
  horizon_days: 45,
  random_seed: 42,
  n_replications: 50,
};

const PRESETS: Array<{
  label: string;
  desc: string;
  patch: Partial<SimulationRequest>;
}> = [
  {
    label: "Baseline",
    desc: "Normal demand & lead times",
    patch: DEFAULT_SIM,
  },
  {
    label: "Holiday Surge",
    desc: "+35% demand, +20% promo",
    patch: {
      ...DEFAULT_SIM,
      service_level: 0.97,
      demand_shock_pct: 35,
      promo_uplift_pct: 20,
      lead_time_multiplier: 1.2,
    },
  },
  {
    label: "Supplier Disruption",
    desc: "1.9× lead time, high σ",
    patch: {
      ...DEFAULT_SIM,
      service_level: 0.96,
      lead_time_multiplier: 1.9,
      lead_time_std_days: 3.5,
      demand_shock_pct: 5,
    },
  },
  {
    label: "Lean Cost-Cutting",
    desc: "88% SL, high holding rate",
    patch: {
      ...DEFAULT_SIM,
      service_level: 0.88,
      holding_cost_rate: 0.34,
      ordering_cost: 30,
      demand_shock_pct: -10,
    },
  },
  {
    label: "VIP Zero-Stockout",
    desc: "99% SL, 2.5× penalty",
    patch: {
      ...DEFAULT_SIM,
      service_level: 0.99,
      stockout_cost_multiplier: 2.5,
      promo_uplift_pct: 10,
    },
  },
];

const fmtCurrency = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);

export function SimulatorTab({
  stores,
  skus,
  selectedStore,
  selectedSku,
  onChangeStore,
  onChangeSku,
}: SimulatorTabProps) {
  const [params, setParams] =
    useState<Omit<SimulationRequest, "store_id" | "sku_id">>(DEFAULT_SIM);
  const [activePreset, setActivePreset] = useState<string>("Baseline");
  const [data, setData] = useState<SimulationResponse | null>(null);
  const [pinned, setPinned] = useState<PinnedScenario[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSim = async (reqOverride?: Partial<SimulationRequest>) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.runSimulation({
        store_id: selectedStore,
        sku_id: selectedSku,
        ...params,
        ...reqOverride,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation failed.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void runSim();
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStore, selectedSku, params]);

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setActivePreset(preset.label);
    setParams((prev) => ({ ...prev, ...preset.patch }));
  };

  const updateField = <K extends keyof typeof params>(
    key: K,
    val: (typeof params)[K]
  ) => {
    setActivePreset("Custom");
    setParams((prev) => ({ ...prev, [key]: val }));
  };

  const pinCurrentScenario = () => {
    if (!data) return;
    const label =
      activePreset === "Custom"
        ? `Custom (${Math.round(params.service_level * 100)}% SL, ${params.demand_shock_pct >= 0 ? "+" : ""}${params.demand_shock_pct}% dem)`
        : activePreset;
    const item: PinnedScenario = {
      id: `${Date.now()}`,
      name: label,
      serviceLevelPct: Math.round(params.service_level * 100),
      demandShockPct: params.demand_shock_pct,
      leadTimeMult: params.lead_time_multiplier,
      totalAnnualCost: data.what_if_kpis.total_annual_cost,
      holdingCost: data.what_if_kpis.holding_cost,
      stockoutCost: data.what_if_kpis.stockout_cost,
      workingCapital: data.what_if_kpis.working_capital,
      fillRatePct: data.what_if_kpis.fill_rate_pct,
      stockoutProbPct: data.monte_carlo_summary.what_if_stockout_prob_pct,
    };
    setPinned((prev) => [...prev.slice(-2), item]);
  };

  return (
    <div className="space-y-6">
      {/* Header & Scope */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            50-Run Monte Carlo What-If Simulator
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Stress-test service levels, supplier lead times, and demand shocks with probabilistic P10–P90 stock fans and scenario comparison.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Store Scope
            </label>
            <select
              value={selectedStore}
              onChange={(e) => onChangeStore(e.target.value)}
              className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Stores</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              SKU Scope
            </label>
            <select
              value={selectedSku}
              onChange={(e) => onChangeSku(e.target.value)}
              className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All SKUs</option>
              {skus.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.id} · {k.name}
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={pinCurrentScenario}
            disabled={!data}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <Pin className="w-3.5 h-3.5" /> Pin ({pinned.length}/3)
          </button>
          <button
            onClick={() => void runSim()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            Run
          </button>
        </div>
      </div>

      {/* One-Click Presets */}
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            onClick={() => applyPreset(p)}
            className={`px-3 py-1.5 rounded-lg border text-left transition-all cursor-pointer ${
              activePreset === p.label
                ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-slate-300"
            }`}
          >
            <div className="text-xs font-semibold">{p.label}</div>
            <div
              className={`text-[10px] ${
                activePreset === p.label ? "text-indigo-100" : "text-slate-400"
              }`}
            >
              {p.desc}
            </div>
          </button>
        ))}
        <button
          onClick={() => applyPreset(PRESETS[0])}
          className="ml-auto inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
      </div>

      {/* Interactive Sliders Grid */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
          <SliderControl
            label="Target Service Level"
            valueLabel={`${Math.round(params.service_level * 100)}%`}
            min={0.8}
            max={0.99}
            step={0.01}
            value={params.service_level}
            onChange={(v) => updateField("service_level", v)}
          />
          <SliderControl
            label="Lead Time Multiplier"
            valueLabel={`${params.lead_time_multiplier.toFixed(2)}×`}
            min={0.5}
            max={2.5}
            step={0.1}
            value={params.lead_time_multiplier}
            onChange={(v) => updateField("lead_time_multiplier", v)}
          />
          <SliderControl
            label="Lead Time Volatility (σ)"
            valueLabel={`${(params.lead_time_std_days ?? 1.2).toFixed(1)}d`}
            min={0.0}
            max={5.0}
            step={0.2}
            value={params.lead_time_std_days ?? 1.2}
            onChange={(v) => updateField("lead_time_std_days", v)}
          />
          <SliderControl
            label="Demand Shock"
            valueLabel={`${params.demand_shock_pct > 0 ? "+" : ""}${params.demand_shock_pct}%`}
            min={-40}
            max={80}
            step={5}
            value={params.demand_shock_pct}
            onChange={(v) => updateField("demand_shock_pct", v)}
          />
          <SliderControl
            label="Promo Uplift"
            valueLabel={`+${params.promo_uplift_pct}%`}
            min={0}
            max={60}
            step={5}
            value={params.promo_uplift_pct}
            onChange={(v) => updateField("promo_uplift_pct", v)}
          />
          <SliderControl
            label="Holding Cost Rate"
            valueLabel={`${Math.round((params.holding_cost_rate ?? 0.24) * 100)}%/yr`}
            min={0.1}
            max={0.5}
            step={0.02}
            value={params.holding_cost_rate ?? 0.24}
            onChange={(v) => updateField("holding_cost_rate", v)}
          />
          <SliderControl
            label="Stockout Penalty Mult."
            valueLabel={`${params.stockout_cost_multiplier.toFixed(1)}×`}
            min={0.5}
            max={3.0}
            step={0.1}
            value={params.stockout_cost_multiplier}
            onChange={(v) => updateField("stockout_cost_multiplier", v)}
          />
          <SliderControl
            label="Fixed Ordering Cost"
            valueLabel={`$${params.ordering_cost ?? 48}`}
            min={10}
            max={250}
            step={5}
            value={params.ordering_cost ?? 48}
            onChange={(v) => updateField("ordering_cost", v)}
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Baseline vs What-If KPI Delta Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              title="What-If Annual Cost"
              value={fmtCurrency(data.what_if_kpis.total_annual_cost)}
              delta={{
                label: `${data.deltas.total_annual_cost >= 0 ? "+" : ""}${fmtCurrency(data.deltas.total_annual_cost)}`,
                tone: data.deltas.total_annual_cost <= 0 ? "good" : "bad",
              }}
              subtitle={`Baseline: ${fmtCurrency(data.baseline_kpis.total_annual_cost)}`}
              accent="indigo"
            />
            <KpiCard
              title="Working Capital Tied"
              value={fmtCurrency(data.what_if_kpis.working_capital)}
              delta={{
                label: `${data.deltas.working_capital >= 0 ? "+" : ""}${fmtCurrency(data.deltas.working_capital)}`,
                tone: data.deltas.working_capital <= 0 ? "good" : "neutral",
              }}
              subtitle={`Avg safety stock: ${data.what_if_kpis.avg_safety_stock} units`}
              accent="amber"
            />
            <KpiCard
              title="MC Stockout Risk (50 runs)"
              value={`${data.monte_carlo_summary.what_if_stockout_prob_pct}%`}
              delta={{
                label: `Base: ${data.monte_carlo_summary.baseline_stockout_prob_pct}%`,
                tone:
                  data.monte_carlo_summary.what_if_stockout_prob_pct <=
                  data.monte_carlo_summary.baseline_stockout_prob_pct
                    ? "good"
                    : "bad",
              }}
              subtitle={`CVaR-95 tail: ${data.monte_carlo_summary.what_if_cvar_95_units} units`}
              accent="rose"
            />
            <KpiCard
              title="Cost-Optimal Service Level"
              value={`${data.optimal_service_level_pct}%`}
              delta={{
                label: `${data.what_if_kpis.fill_rate_pct}% fill`,
                tone: "good",
              }}
              subtitle={`Expected lost sales: ${fmtCurrency(data.monte_carlo_summary.what_if_expected_lost_sales_usd)}`}
              icon={<Sparkles className="w-4 h-4 text-indigo-600" />}
              accent="emerald"
            />
          </div>

          {/* Service-Level Cost Frontier + 50-Run Monte Carlo Fan Trajectory */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
              <div className="mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Service-Level Cost Trade-Off Frontier (80% – 99%)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Balances rising holding cost against falling stockout penalties
                </p>
              </div>
              <div className="h-[320px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.frontier}
                    margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                    <XAxis
                      dataKey="service_level_pct"
                      type="number"
                      domain={[80, 99]}
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
                    />
                    <Tooltip
                      labelFormatter={(v) => `Service Level: ${v}%`}
                      formatter={(v: number) => fmtCurrency(v)}
                      contentStyle={{
                        borderRadius: "8px",
                        borderColor: "#cbd5e1",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <ReferenceLine
                      x={Math.round(params.service_level * 100)}
                      stroke="#4f46e5"
                      strokeDasharray="4 4"
                      label={{
                        value: "Current",
                        position: "top",
                        fill: "#4f46e5",
                        fontSize: 11,
                      }}
                    />
                    <ReferenceLine
                      x={data.optimal_service_level_pct}
                      stroke="#10b981"
                      strokeDasharray="3 3"
                      label={{
                        value: `Opt (${data.optimal_service_level_pct}%)`,
                        position: "insideTopRight",
                        fill: "#059669",
                        fontSize: 11,
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="holding_cost"
                      name="Holding Cost"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="stockout_cost"
                      name="Stockout Cost"
                      stroke="#ef4444"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="total_cost"
                      name="Total Annual Cost"
                      stroke="#0f172a"
                      strokeWidth={2.5}
                      dot={{ r: 2.5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
              <div className="mb-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  45-Day Monte Carlo Stock Fan (P10–P90 across 50 Runs)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Shaded indigo fan shows 10th–90th percentile on-hand inventory under stochastic demand & lead-time shocks
                </p>
              </div>
              <div className="h-[320px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.trajectory}
                    margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                    <XAxis
                      dataKey="day"
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      tickFormatter={(d) => `D${d}`}
                    />
                    <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip
                      labelFormatter={(d) => `Simulation Day ${d}`}
                      contentStyle={{
                        borderRadius: "8px",
                        borderColor: "#cbd5e1",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Area
                      type="monotone"
                      dataKey="opt_p10"
                      stackId="mc"
                      stroke="none"
                      fill="transparent"
                      legendType="none"
                      name="MC P10"
                    />
                    <Area
                      type="monotone"
                      dataKey="ci_width"
                      stackId="mc"
                      stroke="none"
                      fill="#6366f1"
                      fillOpacity={0.2}
                      name="MC P10–P90 Fan"
                    />
                    <Bar
                      dataKey="baseline_stockout"
                      name="Baseline Stockouts"
                      fill="#fda4af"
                      barSize={8}
                    />
                    <Bar
                      dataKey="optimized_stockout"
                      name="What-If Stockouts"
                      fill="#e11d48"
                      barSize={8}
                    />
                    <Line
                      type="monotone"
                      dataKey="rop"
                      name="What-If ROP"
                      stroke="#f59e0b"
                      strokeDasharray="4 4"
                      strokeWidth={1.6}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="baseline_on_hand"
                      name="Baseline Mean"
                      stroke="#94a3b8"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="opt_p50"
                      name="What-If Median (P50)"
                      stroke="#4f46e5"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Monte Carlo Histogram & Pinned Scenario Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                50-Run Total Stockout Distribution
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                Frequency of cumulative 45-day lost units across Monte Carlo replications
              </p>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monte_carlo_summary.distribution_bins}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                    <XAxis dataKey="bucket" tick={{ fontSize: 10, fill: "#64748b" }} />
                    <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: "8px",
                        borderColor: "#cbd5e1",
                        fontSize: "12px",
                      }}
                    />
                    <Bar
                      dataKey="count"
                      name="Replications"
                      fill="#e11d48"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Pinned Scenario Comparison ({pinned.length}/3)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click “Pin” above to snapshot different stress-test settings side by side
                  </p>
                </div>
                {pinned.length > 0 && (
                  <button
                    onClick={() => setPinned([])}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear
                  </button>
                )}
              </div>

              {pinned.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No scenarios pinned yet. Select a preset or tune sliders and click <strong>Pin</strong>.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase text-[10px]">
                      <tr>
                        <th className="px-3 py-2">Scenario</th>
                        <th className="px-3 py-2 text-right">SL</th>
                        <th className="px-3 py-2 text-right">Total Cost</th>
                        <th className="px-3 py-2 text-right">Working Cap</th>
                        <th className="px-3 py-2 text-right">Fill Rate</th>
                        <th className="px-3 py-2 text-right">MC Risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {pinned.map((s) => (
                        <tr key={s.id}>
                          <td className="px-3 py-2.5 font-semibold text-slate-800 dark:text-white">
                            {s.name}
                          </td>
                          <td className="px-3 py-2.5 text-right">{s.serviceLevelPct}%</td>
                          <td className="px-3 py-2.5 text-right font-bold text-indigo-700 dark:text-indigo-300">
                            {fmtCurrency(s.totalAnnualCost)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {fmtCurrency(s.workingCapital)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-emerald-700 dark:text-emerald-400">
                            {s.fillRatePct}%
                          </td>
                          <td className="px-3 py-2.5 text-right text-rose-600 dark:text-rose-400">
                            {s.stockoutProbPct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

interface SliderControlProps {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}

function SliderControl({
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  onChange,
}: SliderControlProps) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
        </span>
        <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
          {valueLabel}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-indigo-600 cursor-pointer"
      />
    </div>
  );
}
