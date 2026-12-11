import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  FileText,
  Loader2,
  Moon,
  Search,
  Sun,
} from "lucide-react";
import { api } from "./api/client";
import { CommandPalette } from "./components/CommandPalette";
import { DataTab } from "./components/DataTab";
import { ForecastTab } from "./components/ForecastTab";
import { InventoryTab } from "./components/InventoryTab";
import { OverviewTab } from "./components/OverviewTab";
import { RebalancingTab } from "./components/RebalancingTab";
import { ReplenishmentTab } from "./components/ReplenishmentTab";
import { SeriesDrawer } from "./components/SeriesDrawer";
import { NAV_ITEMS, Sidebar } from "./components/Sidebar";
import { SimulatorTab } from "./components/SimulatorTab";
import type {
  InventoryResponse,
  OverviewResponse,
  PolicyItem,
  RebalancingResponse,
  TabId,
} from "./types/api";

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [inventory, setInventory] = useState<InventoryResponse | null>(null);
  const [rebalancing, setRebalancing] = useState<RebalancingResponse | null>(
    null
  );
  const [selectedStore, setSelectedStore] = useState<string>("ALL");
  const [selectedSku, setSelectedSku] = useState<string>("ALL");
  const [inspectedPolicy, setInspectedPolicy] = useState<PolicyItem | null>(
    null
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("optistock_theme") === "dark";
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      localStorage.setItem("optistock_theme", darkMode ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, inv, reb] = await Promise.all([
        api.getOverview(),
        api.getInventory(),
        api.solveRebalancing({
          transfer_base_cost: 1.5,
          transfer_per_km_cost: 0.03,
          warehouse_ship_cost: 0.8,
          min_donor_cover_days: 10.0,
          max_transfer_units: 500,
        }),
      ]);
      setOverview(ov);
      setInventory(inv);
      setRebalancing(reb);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not connect to FastAPI backend on port 8000."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAfterMutation = useCallback(async (rebRes: RebalancingResponse) => {
    setRebalancing(rebRes);
    const [ov, inv] = await Promise.all([api.getOverview(), api.getInventory()]);
    setOverview(ov);
    setInventory(inv);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleJumpToSeries = (tab: TabId, storeId: string, skuId: string) => {
    setSelectedStore(storeId);
    setSelectedSku(skuId);
    setActiveTab(tab);
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab);

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        summary={overview?.dataset_summary ?? null}
        rebalancingApplied={overview?.rebalancing_applied ?? false}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 h-14 px-6 lg:px-8 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {currentNav?.label}
            </span>
            {overview && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {overview.kpis.total_series} series ·{" "}
                {overview.kpis.best_model_wape}% WAPE
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-500 dark:text-slate-300 hover:border-slate-300 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quick Jump...</span>
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold">
                ⌘K
              </kbd>
            </button>

            <a
              href={api.getMarkdownReportUrl()}
              download="optistock_executive_brief.md"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
              title="Download Executive Brief (.md)"
            >
              <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="hidden md:inline">Brief (.md)</span>
            </a>

            <button
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              aria-label="Toggle dark mode"
              title={darkMode ? "Switch to Light Mode" : "Switch to Obsidian Dark Mode"}
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full">
          {loading && !overview ? (
            <div className="flex flex-col items-center justify-center py-28 text-slate-500 gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-indigo-600" />
              <div className="text-sm font-medium">
                Training ensemble demand models & solving network optimization...
              </div>
            </div>
          ) : error && !overview ? (
            <div className="max-w-lg mx-auto mt-16 p-6 bg-white dark:bg-slate-900 rounded-xl border border-rose-200 dark:border-rose-800 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-semibold">
                <AlertCircle className="w-5 h-5" /> Backend Connection Error
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">{error}</p>
              <p className="text-xs text-slate-500">
                Start the FastAPI backend with:{" "}
                <code className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                  backend/.venv/bin/uvicorn app.main:app --app-dir backend --port 8000
                </code>
              </p>
              <button
                onClick={() => void loadAll()}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            overview && (
              <>
                {activeTab === "overview" && (
                  <OverviewTab
                    data={overview}
                    onJumpToSeries={handleJumpToSeries}
                    onSelectTab={setActiveTab}
                    onInspectPolicy={setInspectedPolicy}
                  />
                )}
                {activeTab === "forecast" && (
                  <ForecastTab
                    stores={overview.stores}
                    skus={overview.skus}
                    selectedStore={selectedStore}
                    selectedSku={selectedSku}
                    onChangeStore={setSelectedStore}
                    onChangeSku={setSelectedSku}
                  />
                )}
                {activeTab === "inventory" && inventory && (
                  <InventoryTab
                    data={inventory}
                    onInspectPolicy={setInspectedPolicy}
                  />
                )}
                {activeTab === "replenishment" && <ReplenishmentTab />}
                {activeTab === "rebalancing" && (
                  <RebalancingTab
                    initialData={rebalancing}
                    onUpdated={refreshAfterMutation}
                  />
                )}
                {activeTab === "simulator" && (
                  <SimulatorTab
                    stores={overview.stores}
                    skus={overview.skus}
                    selectedStore={selectedStore}
                    selectedSku={selectedSku}
                    onChangeStore={setSelectedStore}
                    onChangeSku={setSelectedSku}
                  />
                )}
                {activeTab === "data" && (
                  <DataTab
                    summary={overview.dataset_summary}
                    onDatasetReloaded={loadAll}
                  />
                )}
              </>
            )
          )}
        </main>
      </div>

      <SeriesDrawer
        policy={inspectedPolicy}
        onClose={() => setInspectedPolicy(null)}
        onJumpToSeries={handleJumpToSeries}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        stores={overview?.stores ?? []}
        skus={overview?.skus ?? []}
        policies={inventory?.policies ?? []}
        onSelectTab={setActiveTab}
        onJumpToSeries={handleJumpToSeries}
        onInspectPolicy={setInspectedPolicy}
      />
    </div>
  );
}
