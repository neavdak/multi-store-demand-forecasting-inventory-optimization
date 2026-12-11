import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Package,
  Search,
  Store,
  X,
} from "lucide-react";
import type { FilterOption, PolicyItem, TabId } from "../types/api";
import { NAV_ITEMS } from "./Sidebar";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  stores: FilterOption[];
  skus: FilterOption[];
  policies: PolicyItem[];
  onSelectTab: (tab: TabId) => void;
  onJumpToSeries: (tab: TabId, storeId: string, skuId: string) => void;
  onInspectPolicy: (policy: PolicyItem) => void;
}

export function CommandPalette({
  open,
  onClose,
  stores,
  skus,
  policies,
  onSelectTab,
  onJumpToSeries,
  onInspectPolicy,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const matchedTabs = useMemo(
    () =>
      NAV_ITEMS.filter(
        (n) =>
          !q ||
          n.label.toLowerCase().includes(q) ||
          n.description.toLowerCase().includes(q)
      ),
    [q]
  );

  const matchedRisks = useMemo(
    () =>
      policies
        .filter((p) => p.status === "STOCKOUT_RISK" || q.length > 0)
        .filter((p) => {
          if (!q) return p.status === "STOCKOUT_RISK";
          const hay =
            `${p.store_id} ${p.store_name} ${p.sku_id} ${p.sku_name} ${p.abc_xyz}`.toLowerCase();
          return hay.includes(q);
        })
        .slice(0, 6),
    [policies, q]
  );

  const matchedStores = useMemo(
    () =>
      stores
        .filter(
          (s) =>
            !q ||
            s.id.toLowerCase().includes(q) ||
            s.name.toLowerCase().includes(q)
        )
        .slice(0, 4),
    [stores, q]
  );

  const matchedSkus = useMemo(
    () =>
      skus
        .filter(
          (k) =>
            !q ||
            k.id.toLowerCase().includes(q) ||
            k.name.toLowerCase().includes(q)
        )
        .slice(0, 4),
    [skus, q]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center pt-20 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view, store, SKU, or stockout alert..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-3 space-y-4 text-xs">
          {matchedTabs.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Views
              </div>
              <div className="space-y-0.5">
                {matchedTabs.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      onSelectTab(t.id);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                      <Compass className="w-3.5 h-3.5 text-indigo-500" />
                      {t.label}
                    </span>
                    <span className="text-slate-400">{t.description}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedRisks.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {q ? "Matching Store × SKU Nodes" : "Urgent Stockout Alerts"}
              </div>
              <div className="space-y-0.5">
                {matchedRisks.map((p) => (
                  <button
                    key={`${p.store_id}-${p.sku_id}`}
                    onClick={() => {
                      onInspectPolicy(p);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-slate-800 dark:text-slate-100">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 ${
                          p.status === "STOCKOUT_RISK"
                            ? "text-rose-500"
                            : "text-emerald-500"
                        }`}
                      />
                      <span className="font-medium">{p.store_name}</span>
                      <span className="text-slate-400">·</span>
                      <span>{p.sku_name}</span>
                    </span>
                    <span className="tabular-nums text-slate-500 dark:text-slate-400">
                      {p.days_of_cover}d cover · {p.abc_xyz}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {(matchedStores.length > 0 || matchedSkus.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {matchedStores.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Forecast by Store
                  </div>
                  {matchedStores.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => {
                        onJumpToSeries("forecast", s.id, "ALL");
                        onClose();
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                        <Store className="w-3.5 h-3.5 text-slate-400" />
                        {s.name}
                      </span>
                      <ArrowRight className="w-3 h-3 text-slate-400" />
                    </button>
                  ))}
                </div>
              )}

              {matchedSkus.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Forecast by SKU
                  </div>
                  {matchedSkus.map((k) => (
                    <button
                      key={k.id}
                      onClick={() => {
                        onJumpToSeries("forecast", "ALL", k.id);
                        onClose();
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 truncate">
                        <Package className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{k.name}</span>
                      </span>
                      <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
