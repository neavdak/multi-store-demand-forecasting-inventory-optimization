import { useMemo, useState } from "react";
import { ArrowUpDown, Download, Flame, Search } from "lucide-react";
import type { InventoryResponse, PolicyItem } from "../types/api";

interface InventoryTabProps {
  data: InventoryResponse;
  onInspectPolicy: (policy: PolicyItem) => void;
}

type SortKey =
  | "on_hand"
  | "rop"
  | "order_up_to_level"
  | "safety_stock"
  | "eoq"
  | "days_of_cover"
  | "recommended_order_qty"
  | "total_annual_cost";

const STATUS_BADGE: Record<PolicyItem["status"], string> = {
  STOCKOUT_RISK:
    "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
  HEALTHY:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  OVERSTOCK:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
};

export function InventoryTab({ data, onInspectPolicy }: InventoryTabProps) {
  const [selectedCell, setSelectedCell] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("days_of_cover");
  const [sortAsc, setSortAsc] = useState(true);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.policies
      .filter((p) => {
        if (selectedCell !== "ALL" && p.abc_xyz !== selectedCell) return false;
        if (statusFilter === "SPOILAGE_RISK") {
          if (!p.spoilage_risk) return false;
        } else if (statusFilter !== "ALL" && p.status !== statusFilter) {
          return false;
        }
        if (q) {
          const hay =
            `${p.store_id} ${p.store_name} ${p.sku_id} ${p.sku_name} ${p.category} ${p.abc_xyz}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = a[sortKey] - b[sortKey];
        return sortAsc ? diff : -diff;
      });
  }, [data.policies, selectedCell, statusFilter, search, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "store_id",
      "store_name",
      "sku_id",
      "sku_name",
      "abc_xyz",
      "status",
      "perishable",
      "spoilage_risk",
      "on_hand",
      "on_order",
      "safety_stock",
      "rop",
      "eoq",
      "order_up_to_level",
      "days_of_cover",
      "service_level",
      "recommended_order_qty",
      "total_annual_cost",
    ];
    const rows = filtered.map((p) =>
      headers.map((h) => JSON.stringify(p[h as keyof PolicyItem] ?? "")).join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "inventory_policies.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const cellMap = new Map(data.abc_xyz_matrix.map((c) => [c.code, c]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            ABC-XYZ Segmentation, (s, Q) / (R, S) Policies & Spoilage
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Click any ABC-XYZ cell to filter, or click any table row to open the exact policy formula & spoilage inspector.
          </p>
        </div>
        <button
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-700 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Export Filtered CSV ({filtered.length})
        </button>
      </div>

      {/* 3x3 ABC-XYZ Matrix */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              ABC (Revenue) × XYZ (Demand Volatility) Matrix
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              X: CV ≤ 0.35 (Stable) · Y: 0.35–0.65 (Moderate) · Z: CV &gt; 0.65 (Volatile)
            </p>
          </div>
          {selectedCell !== "ALL" && (
            <button
              onClick={() => setSelectedCell("ALL")}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Clear {selectedCell} filter
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {["A", "B", "C"].map((abc) =>
            ["X", "Y", "Z"].map((xyz) => {
              const code = `${abc}${xyz}`;
              const cell = cellMap.get(code);
              const active = selectedCell === code;
              return (
                <button
                  key={code}
                  onClick={() => setSelectedCell(active ? "ALL" : code)}
                  className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                    active
                      ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40 ring-2 ring-indigo-600/20"
                      : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {code}
                    </span>
                    <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                      SL {cell?.avg_service_level ?? 92}%
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between text-xs tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300">
                      <strong className="text-slate-900 dark:text-white">
                        {cell?.count ?? 0}
                      </strong>{" "}
                      pairs · {cell?.revenue_share_pct ?? 0}% rev
                    </span>
                    {(cell?.stockout_risk_count ?? 0) > 0 && (
                      <span className="text-rose-600 dark:text-rose-400 font-semibold">
                        {cell?.stockout_risk_count} risk
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Filters & Policy Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                "ALL",
                "STOCKOUT_RISK",
                "HEALTHY",
                "OVERSTOCK",
                "SPOILAGE_RISK",
              ] as const
            ).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                  statusFilter === st
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-indigo-600 dark:border-indigo-600"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50"
                }`}
              >
                {st.replace("_", " ")}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search store, SKU, category..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-lg w-60 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-2.5">Store</th>
                <th className="px-4 py-2.5">SKU</th>
                <th className="px-3 py-2.5">Class</th>
                <th className="px-3 py-2.5">Status</th>
                <th
                  className="px-3 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("on_hand")}
                >
                  <span className="inline-flex items-center gap-1">
                    On Hand <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="px-3 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("safety_stock")}
                >
                  <span className="inline-flex items-center gap-1">
                    SS <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="px-3 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("rop")}
                >
                  <span className="inline-flex items-center gap-1">
                    ROP <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="px-3 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("eoq")}
                >
                  <span className="inline-flex items-center gap-1">
                    EOQ <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="px-3 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("order_up_to_level")}
                >
                  <span className="inline-flex items-center gap-1">
                    (7d, S) <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="px-3 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("days_of_cover")}
                >
                  <span className="inline-flex items-center gap-1">
                    Cover <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="px-3 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("recommended_order_qty")}
                >
                  <span className="inline-flex items-center gap-1">
                    Rec. Order <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
                <th
                  className="px-4 py-2.5 text-right cursor-pointer"
                  onClick={() => toggleSort("total_annual_cost")}
                >
                  <span className="inline-flex items-center gap-1">
                    Annual Cost <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
              {filtered.map((p) => (
                <tr
                  key={`${p.store_id}-${p.sku_id}`}
                  onClick={() => onInspectPolicy(p)}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer"
                >
                  <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                    <span className="text-slate-400 mr-1">{p.store_id}</span>
                    {p.store_name}
                  </td>
                  <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    <span className="text-slate-400 mr-1">{p.sku_id}</span>
                    {p.sku_name}
                    {p.spoilage_risk && (
                      <Flame
                        className="w-3.5 h-3.5 text-orange-500 inline ml-1.5"
                        aria-label="Perishable spoilage risk"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                      {p.abc_xyz}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${STATUS_BADGE[p.status]}`}
                    >
                      {p.status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-800 dark:text-slate-100 font-medium">
                    {p.on_hand}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                    {p.safety_stock}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                    {p.rop}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                    {p.eoq}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                    {p.order_up_to_level}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                    {p.days_of_cover}d
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-indigo-700 dark:text-indigo-300">
                    {p.recommended_order_qty > 0
                      ? `+${p.recommended_order_qty}`
                      : "0"}
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-800 dark:text-slate-100 font-medium">
                    ${p.total_annual_cost.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
