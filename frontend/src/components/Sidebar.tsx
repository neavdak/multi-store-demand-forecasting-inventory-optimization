import {
  Activity,
  ArrowLeftRight,
  Boxes,
  Database,
  LayoutDashboard,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import type { DatasetSummary, TabId } from "../types/api";

interface SidebarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  summary: DatasetSummary | null;
  rebalancingApplied?: boolean;
}

export const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: "overview",
    label: "Control Tower",
    description: "Health, insights & risks",
    icon: LayoutDashboard,
  },
  {
    id: "forecast",
    label: "Demand Forecast",
    description: "Ensemble, promos & P10–P90",
    icon: TrendingUp,
  },
  {
    id: "inventory",
    label: "Inventory & ABC-XYZ",
    description: "(s, Q), (R, S) & spoilage",
    icon: Boxes,
  },
  {
    id: "replenishment",
    label: "Replenishment & POs",
    description: "Budget-constrained PO LP",
    icon: ShoppingCart,
  },
  {
    id: "rebalancing",
    label: "Rebalancing LP",
    description: "Geo-network & transfers",
    icon: ArrowLeftRight,
  },
  {
    id: "simulator",
    label: "What-If Simulator",
    description: "Monte Carlo & scenarios",
    icon: SlidersHorizontal,
  },
  {
    id: "data",
    label: "Data & CSV",
    description: "Generator & upload",
    icon: Database,
  },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  summary,
  rebalancingApplied = false,
}: SidebarProps) {
  return (
    <aside className="w-64 shrink-0 bg-slate-900 dark:bg-slate-950 text-slate-100 flex flex-col min-h-screen border-r border-slate-800">
      <div className="px-5 py-5 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-sm">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-white">
              OptiStock AI
            </h1>
            <p className="text-[11px] text-slate-400">
              Multi-Store Control Tower
            </p>
          </div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-center gap-3 cursor-pointer ${
                active
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium leading-tight">
                  {item.label}
                </div>
                <div
                  className={`text-[11px] truncate ${
                    active ? "text-indigo-100" : "text-slate-400"
                  }`}
                >
                  {item.description}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {summary && (
        <div className="p-4 m-3 rounded-xl bg-slate-800/70 border border-slate-700/70 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-slate-400 uppercase tracking-wider text-[10px] font-semibold">
              Active Dataset
            </span>
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-medium">
              {summary.source.startsWith("csv:") ? "Custom CSV" : "Synthetic"}
            </span>
          </div>
          {rebalancingApplied && (
            <div className="px-2 py-1 rounded bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-[10px] font-medium">
              Live LP Rebalance Active
            </div>
          )}
          <div className="grid grid-cols-3 gap-1 pt-1 text-center">
            <div className="bg-slate-900/60 rounded p-1.5">
              <div className="font-bold text-white tabular-nums">
                {summary.num_stores}
              </div>
              <div className="text-[10px] text-slate-400">Stores</div>
            </div>
            <div className="bg-slate-900/60 rounded p-1.5">
              <div className="font-bold text-white tabular-nums">
                {summary.num_skus}
              </div>
              <div className="text-[10px] text-slate-400">SKUs</div>
            </div>
            <div className="bg-slate-900/60 rounded p-1.5">
              <div className="font-bold text-white tabular-nums">
                {summary.num_days}d
              </div>
              <div className="text-[10px] text-slate-400">History</div>
            </div>
          </div>
          <div className="text-[11px] text-slate-400 pt-1 tabular-nums">
            {summary.date_start} → {summary.date_end}
          </div>
        </div>
      )}
    </aside>
  );
}
