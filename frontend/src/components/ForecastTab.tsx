import { useEffect, useState } from "react";
import { Award, Flame, Loader2, Sparkles, Zap } from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import type { FilterOption, ForecastResponse } from "../types/api";

interface ForecastTabProps {
  stores: FilterOption[];
  skus: FilterOption[];
  selectedStore: string;
  selectedSku: string;
  onChangeStore: (id: string) => void;
  onChangeSku: (id: string) => void;
}

export function ForecastTab({
  stores,
  skus,
  selectedStore,
  selectedSku,
  onChangeStore,
  onChangeSku,
}: ForecastTabProps) {
  const [horizonDays, setHorizonDays] = useState<number>(28);
  const [promoEnabled, setPromoEnabled] = useState<boolean>(false);
  const [promoStartDay, setPromoStartDay] = useState<number>(7);
  const [promoDays, setPromoDays] = useState<number>(5);
  const [promoDiscountPct, setPromoDiscountPct] = useState<number>(0.25);

  const [showModels, setShowModels] = useState({
    actual: true,
    ensemble: true,
    histGbt: false,
    ridge: false,
    naive: false,
    band: true,
  });

  const [data, setData] = useState<ForecastResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getForecast(selectedStore, selectedSku, {
        horizonDays,
        promoStartDay: promoEnabled ? promoStartDay : null,
        promoDays: promoEnabled ? promoDays : 0,
        promoDiscountPct: promoEnabled ? promoDiscountPct : 0,
      })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    selectedStore,
    selectedSku,
    horizonDays,
    promoEnabled,
    promoStartDay,
    promoDays,
    promoDiscountPct,
  ]);

  const splitDate = data?.series.find((pt) => pt.phase === "forecast")?.date;
  const promoWindowPoints = data?.series.filter(
    (pt) => pt.phase === "forecast" && pt.promo === 1
  );
  const promoWindowStart = promoWindowPoints?.[0]?.date;
  const promoWindowEnd =
    promoWindowPoints && promoWindowPoints.length > 0
      ? promoWindowPoints[promoWindowPoints.length - 1].date
      : undefined;

  const bestWape = data
    ? Math.min(...data.model_metrics.map((m) => m.wape))
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Ensemble Demand Forecasting & Conformal Calibration
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Optimal HistGBT + Ridge blend, split-conformal P10–P90 intervals, seasonality decomposition, and live upcoming promo simulation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Store Scope
            </label>
            <select
              value={selectedStore}
              onChange={(e) => onChangeStore(e.target.value)}
              className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Stores (Portfolio)</option>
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
              <option value="ALL">All SKUs (Category Total)</option>
              {skus.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.id} · {k.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Horizon
            </label>
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
              {[14, 28, 45, 60].map((h) => (
                <button
                  key={h}
                  onClick={() => setHorizonDays(h)}
                  className={`px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    horizonDays === h
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {h}d
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Live Upcoming Promotion Planner Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 flex flex-wrap items-center gap-5">
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
          <input
            type="checkbox"
            checked={promoEnabled}
            onChange={(e) => setPromoEnabled(e.target.checked)}
            className="w-4 h-4 accent-indigo-600 rounded"
          />
          <Zap className="w-4 h-4 text-amber-500" />
          Simulate Planned Promotion
        </label>

        {promoEnabled ? (
          <div className="flex flex-wrap items-center gap-5 flex-1 text-xs">
            <label className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                Start Day (D+{promoStartDay}):
              </span>
              <input
                type="range"
                min={1}
                max={Math.max(2, horizonDays - 3)}
                value={promoStartDay}
                onChange={(e) => setPromoStartDay(Number(e.target.value))}
                className="w-24 accent-indigo-600"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                Duration ({promoDays}d):
              </span>
              <input
                type="range"
                min={2}
                max={14}
                value={promoDays}
                onChange={(e) => setPromoDays(Number(e.target.value))}
                className="w-24 accent-indigo-600"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                Discount ({Math.round(promoDiscountPct * 100)}%):
              </span>
              <input
                type="range"
                min={0.1}
                max={0.45}
                step={0.05}
                value={promoDiscountPct}
                onChange={(e) => setPromoDiscountPct(Number(e.target.value))}
                className="w-24 accent-indigo-600"
              />
            </label>
          </div>
        ) : (
          <span className="text-xs text-slate-400">
            Toggle to inject a future discount campaign into the recursive ML rollout
          </span>
        )}

        {data && (
          <div className="ml-auto flex items-center gap-2 text-[11px] tabular-nums">
            <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold">
              Hist. Promo Lift: {data.promo_lift_pct > 0 ? `+${data.promo_lift_pct}%` : `${data.promo_lift_pct}%`}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-semibold">
              Conformal Δ: {data.conformal_delta >= 0 ? `+${data.conformal_delta}` : data.conformal_delta}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center py-16 text-slate-500 gap-2">
          <Loader2 className="w-5 h-5 animate-spin" /> Loading forecast series...
        </div>
      ) : (
        data && (
          <>
            {/* Main Forecast Chart */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Historical Sales, Backtest Fit & {data.horizon_days}-Day Conformal Forecast
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Toggle individual models to compare backtest tracking and calibrated P10–P90 uncertainty band.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {[
                    { key: "actual", label: "Actual" },
                    { key: "ensemble", label: "Ensemble" },
                    { key: "histGbt", label: "HistGBT" },
                    { key: "ridge", label: "Ridge" },
                    { key: "naive", label: "Naive" },
                    { key: "band", label: "P10–P90" },
                  ].map((t) => {
                    const on = showModels[t.key as keyof typeof showModels];
                    return (
                      <button
                        key={t.key}
                        onClick={() =>
                          setShowModels((prev) => ({
                            ...prev,
                            [t.key]: !prev[t.key as keyof typeof showModels],
                          }))
                        }
                        className={`px-2.5 py-1 rounded-full border font-medium cursor-pointer ${
                          on
                            ? "bg-slate-900 text-white border-slate-900 dark:bg-indigo-600 dark:border-indigo-600"
                            : "bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                  {loading && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 ml-1" />
                  )}
                </div>
              </div>

              <div className="h-[360px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.series}
                    margin={{ top: 22, right: 16, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      minTickGap={24}
                    />
                    <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: "8px",
                        borderColor: "#cbd5e1",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    {promoWindowStart && promoWindowEnd && (
                      <ReferenceArea
                        x1={promoWindowStart}
                        x2={promoWindowEnd}
                        fill="#f59e0b"
                        fillOpacity={0.15}
                        label={{
                          value: "Planned Promo",
                          position: "insideTop",
                          fill: "#d97706",
                          fontSize: 11,
                        }}
                      />
                    )}
                    {splitDate && (
                      <ReferenceLine
                        x={splitDate}
                        stroke="#64748b"
                        strokeDasharray="4 4"
                        label={{
                          value: "Forecast Start",
                          position: "top",
                          fill: "#64748b",
                          fontSize: 11,
                        }}
                      />
                    )}
                    {showModels.band && (
                      <>
                        <Area
                          type="monotone"
                          dataKey="p10"
                          stackId="ci"
                          stroke="none"
                          fill="transparent"
                          legendType="none"
                          name="P10 Base"
                        />
                        <Area
                          type="monotone"
                          dataKey="ci_width"
                          stackId="ci"
                          stroke="none"
                          fill="#6366f1"
                          fillOpacity={0.18}
                          name="Calibrated P10–P90"
                        />
                      </>
                    )}
                    {showModels.actual && (
                      <Line
                        type="monotone"
                        dataKey="actual"
                        name="Actual Sales"
                        stroke="#0f172a"
                        strokeWidth={2}
                        dot={false}
                      />
                    )}
                    {showModels.ensemble && (
                      <Line
                        type="monotone"
                        dataKey="pred_ensemble"
                        name="Backtest (Ensemble)"
                        stroke="#10b981"
                        strokeWidth={2}
                        strokeDasharray="3 2"
                        dot={false}
                      />
                    )}
                    {showModels.histGbt && (
                      <Line
                        type="monotone"
                        dataKey="pred_hist_gbt"
                        name="Backtest (HistGBT)"
                        stroke="#06b6d4"
                        strokeWidth={1.6}
                        dot={false}
                      />
                    )}
                    {showModels.ridge && (
                      <Line
                        type="monotone"
                        dataKey="pred_ridge"
                        name="Backtest (Ridge)"
                        stroke="#f59e0b"
                        strokeWidth={1.4}
                        dot={false}
                      />
                    )}
                    {showModels.naive && (
                      <Line
                        type="monotone"
                        dataKey="pred_seasonal_naive"
                        name="Backtest (Naive 7d)"
                        stroke="#94a3b8"
                        strokeWidth={1.3}
                        dot={false}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="forecast"
                      name="Ensemble Forecast"
                      stroke="#4f46e5"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 4-Model Benchmark + Feature Importances */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {data.backtest_days}-Day Temporal Backtest Benchmark (4 Models)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Optimal HistGBT + Ridge blend evaluated on out-of-time holdout
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="px-4 py-2.5">Model</th>
                        <th className="px-4 py-2.5 text-right">WAPE %</th>
                        <th className="px-4 py-2.5 text-right">MAE</th>
                        <th className="px-4 py-2.5 text-right">RMSE</th>
                        <th className="px-4 py-2.5 text-right">Bias %</th>
                        <th className="px-4 py-2.5 text-right">80% Cov</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {data.model_metrics.map((m) => {
                        const isBest = bestWape !== null && m.wape === bestWape;
                        return (
                          <tr
                            key={m.model_id}
                            className={
                              isBest ? "bg-indigo-50/40 dark:bg-indigo-950/30" : ""
                            }
                          >
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-white flex items-center gap-1.5">
                              {isBest && (
                                <Award className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              )}
                              {m.model_name}
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-slate-900 dark:text-white">
                              {m.wape}%
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                              {m.mae}
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                              {m.rmse}
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                              {m.bias > 0 ? `+${m.bias}%` : `${m.bias}%`}
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                              {m.coverage_80 !== null ? `${m.coverage_80}%` : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
                <div className="mb-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Top Demand Drivers (Permutation Importance)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Normalized share of MAE reduction in HistGBT
                  </p>
                </div>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.feature_importances.slice(0, 8)}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 24, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 11, fill: "#64748b" }}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <YAxis
                        type="category"
                        dataKey="feature"
                        tick={{ fontSize: 11, fill: "#64748b" }}
                        width={90}
                      />
                      <Tooltip
                        formatter={(v: number) => `${v}%`}
                        contentStyle={{
                          borderRadius: "8px",
                          borderColor: "#cbd5e1",
                          fontSize: "12px",
                        }}
                      />
                      <Bar
                        dataKey="importance_pct"
                        name="Importance"
                        fill="#4f46e5"
                        radius={[0, 4, 4, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Seasonality Decomposition + Anomalies + Hardest Series */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Weekly Seasonality Index
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  100 = average day across selected scope
                </p>
                <div className="h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.weekly_seasonality}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" strokeOpacity={0.35} />
                      <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#64748b" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                      <Tooltip
                        formatter={(v: number) => `${v} idx`}
                        contentStyle={{
                          borderRadius: "8px",
                          borderColor: "#cbd5e1",
                          fontSize: "12px",
                        }}
                      />
                      <ReferenceLine y={100} stroke="#64748b" strokeDasharray="3 3" />
                      <Bar dataKey="index" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
                <div className="flex items-center gap-1.5 mb-3">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Detected Demand Anomalies (90d)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Dates exceeding |z| ≥ 2.2 vs. rolling baseline
                    </p>
                  </div>
                </div>
                {data.anomalies.length === 0 ? (
                  <div className="text-xs text-slate-400 py-8 text-center">
                    No significant demand anomalies in the last 90 days.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[200px] overflow-y-auto text-xs tabular-nums">
                    {data.anomalies.map((a) => (
                      <div
                        key={a.date}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60"
                      >
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {a.date}
                          </span>
                          {a.promo === 1 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-[10px]">
                              Promo
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span
                            className={`font-bold ${
                              a.type === "SPIKE"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {a.sales} ({a.z_score > 0 ? `+${a.z_score}σ` : `${a.z_score}σ`})
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
                <div className="flex items-center gap-1.5 mb-3">
                  <Flame className="w-4 h-4 text-rose-500" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Hardest-to-Forecast Series
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Click a row to inspect that series
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5 max-h-[200px] overflow-y-auto text-xs tabular-nums">
                  {data.series_accuracy.slice(0, 6).map((sa) => (
                    <button
                      key={`${sa.store_id}-${sa.sku_id}`}
                      onClick={() => {
                        onChangeStore(sa.store_id);
                        onChangeSku(sa.sku_id);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-left cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                          {sa.store_id} · {sa.sku_name}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Avg {sa.mean_daily_actual}/d · Cov {sa.coverage_80 ?? 80}%
                        </div>
                      </div>
                      <span className="font-bold text-rose-600 dark:text-rose-400 shrink-0">
                        {sa.wape}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
