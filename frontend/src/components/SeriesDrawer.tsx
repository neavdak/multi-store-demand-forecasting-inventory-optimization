import {
  AlertTriangle,
  ArrowRight,
  Flame,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { PolicyItem, TabId } from "../types/api";

interface SeriesDrawerProps {
  policy: PolicyItem | null;
  onClose: () => void;
  onJumpToSeries: (tab: TabId, storeId: string, skuId: string) => void;
}

export function SeriesDrawer({
  policy,
  onClose,
  onJumpToSeries,
}: SeriesDrawerProps) {
  if (!policy) return null;

  const statusTone =
    policy.status === "STOCKOUT_RISK"
      ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800"
      : policy.status === "OVERSTOCK"
      ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
      : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800";

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-2xs flex justify-end"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto shadow-2xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold">
                {policy.abc_xyz}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusTone}`}
              >
                {policy.status.replace("_", " ")}
              </span>
              {policy.perishable && (
                <span className="px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800 text-[10px] font-semibold">
                  Perishable ({policy.shelf_life_days}d)
                </span>
              )}
            </div>
            <h3 className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
              {policy.sku_name}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {policy.store_id} · {policy.store_name} ({policy.region}) ·{" "}
              {policy.category}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Position Strip */}
        <div className="grid grid-cols-3 gap-2.5 text-center tabular-nums">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[10px] uppercase text-slate-400 font-semibold">
              On Hand / Order
            </div>
            <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">
              {policy.on_hand}{" "}
              <span className="text-xs font-normal text-slate-400">
                (+{policy.on_order})
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[10px] uppercase text-slate-400 font-semibold">
              Days of Cover
            </div>
            <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">
              {policy.days_of_cover}d
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[10px] uppercase text-slate-400 font-semibold">
              Daily Demand
            </div>
            <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">
              {policy.mean_daily_demand}{" "}
              <span className="text-xs font-normal text-slate-400">
                ±{policy.demand_std}
              </span>
            </div>
          </div>
        </div>

        {policy.spoilage_risk && (
          <div className="rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 p-3.5 text-xs flex items-start gap-2.5 text-orange-800 dark:text-orange-200">
            <Flame className="w-4 h-4 shrink-0 mt-0.5 text-orange-600" />
            <div>
              <div className="font-semibold">Perishable Spoilage Alert</div>
              <div className="mt-0.5">
                {policy.days_of_cover}d cover exceeds {policy.shelf_life_days}d shelf life —{" "}
                <strong>{policy.at_risk_spoilage_units} units</strong> (${policy.spoilage_value.toLocaleString()}) at risk of expiration.
              </div>
            </div>
          </div>
        )}

        {/* (s, Q) vs (R, S) Policy Comparison */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Continuous (s, Q) vs. Periodic (R, S) Policy
          </h4>
          <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
            <div className="rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 p-3 space-y-1">
              <div className="font-bold text-indigo-900 dark:text-indigo-200">
                Continuous (s, Q)
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Safety Stock:</span>
                <strong>{policy.safety_stock}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Reorder Point (s):</span>
                <strong>{policy.rop}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">EOQ (Q*):</span>
                <strong>{policy.eoq}</strong>
              </div>
              <div className="flex justify-between pt-1 border-t border-indigo-200/50 dark:border-indigo-800">
                <span className="text-slate-500 dark:text-slate-400">Order Now:</span>
                <strong className="text-indigo-700 dark:text-indigo-300">
                  +{policy.recommended_order_qty}
                </strong>
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 space-y-1">
              <div className="font-bold text-slate-800 dark:text-slate-100">
                Periodic ({policy.review_period_days}d, S)
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Review Cycle (R):</span>
                <strong>{policy.review_period_days}d</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Order-Up-To (S):</span>
                <strong>{policy.order_up_to_level}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Newsvendor CR:</span>
                <strong>{Math.round(policy.newsvendor_cr * 100)}%</strong>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Review Order:</span>
                <strong>+{policy.periodic_order_qty}</strong>
              </div>
            </div>
          </div>
        </div>

        {/* Live Formula Math Inspector */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Exact Policy Math Breakdown
          </h4>
          <div className="rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] p-3 space-y-1.5 leading-relaxed">
            <div>
              σ_LT = √({policy.lead_time_days} × {policy.demand_std}² +{" "}
              {policy.mean_daily_demand}² × {policy.lead_time_std}²) ={" "}
              <span className="text-emerald-300">{policy.sigma_lt}</span>
            </div>
            <div>
              SS = z({Math.round(policy.service_level * 100)}%) × σ_LT ={" "}
              {policy.z_score} × {policy.sigma_lt} ={" "}
              <span className="text-indigo-300">{policy.safety_stock} units</span>
            </div>
            <div>
              ROP = {policy.mean_daily_demand} × {policy.lead_time_days} +{" "}
              {policy.safety_stock} ={" "}
              <span className="text-amber-300">{policy.rop} units</span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
            <div>Holding: ${policy.annual_holding_cost.toLocaleString()}/yr</div>
            <div>Ordering: ${policy.annual_ordering_cost.toLocaleString()}/yr</div>
            <div>Stockout: ${policy.annual_stockout_cost.toLocaleString()}/yr</div>
          </div>
          {policy.annual_savings_vs_naive > 0 && (
            <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-1 pt-1">
              <AlertTriangle className="w-3.5 h-3.5" /> Saves $
              {policy.annual_savings_vs_naive.toLocaleString()}/yr vs. 14d heuristic
            </div>
          )}
        </div>

        {/* Deep-link actions */}
        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            onClick={() => {
              onJumpToSeries("forecast", policy.store_id, policy.sku_id);
              onClose();
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Open Forecast <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              onJumpToSeries("simulator", policy.store_id, policy.sku_id);
              onClose();
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Stress-Test
          </button>
        </div>
      </aside>
    </div>
  );
}
