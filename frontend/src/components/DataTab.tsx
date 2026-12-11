import { useState, type DragEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  UploadCloud,
} from "lucide-react";
import { api } from "../api/client";
import type { DatasetSummary } from "../types/api";

interface DataTabProps {
  summary: DatasetSummary | null;
  onDatasetReloaded: () => Promise<void>;
}

export function DataTab({ summary, onDatasetReloaded }: DataTabProps) {
  const [numStores, setNumStores] = useState(6);
  const [numSkus, setNumSkus] = useState(10);
  const [numDays, setNumDays] = useState(365);
  const [seed, setSeed] = useState(42);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGenerate = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.generateDataset({
        num_stores: numStores,
        num_skus: numSkus,
        num_days: numDays,
        seed,
      });
      await onDatasetReloaded();
      setStatusMsg(
        `Generated ${res.total_rows.toLocaleString()} rows across ${res.num_stores} stores × ${res.num_skus} SKUs (${res.num_days} days) and retrained ML models.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Generation failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.uploadCsv(file);
      await onDatasetReloaded();
      setStatusMsg(
        `Loaded '${file.name}': ${res.total_rows.toLocaleString()} rows across ${res.num_stores} stores × ${res.num_skus} SKUs (${res.num_days} days).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "CSV upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileUpload(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Dataset Management, Synthetic Generator & CSV Upload
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Regenerate multi-store retail simulations or upload your own historical sales CSV to retrain forecasting & optimization models.
          </p>
        </div>
        <a
          href={api.getTemplateUrl()}
          download="retail_data_template.csv"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-700"
        >
          <Download className="w-3.5 h-3.5" /> Download CSV Template
        </a>
      </div>

      {statusMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <div>{statusMsg}</div>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <div>{errorMsg}</div>
        </div>
      )}

      {summary && summary.warnings.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs space-y-1">
          <div className="font-semibold">Ingestion Warnings:</div>
          <ul className="list-disc pl-4 space-y-0.5">
            {summary.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Current Dataset Summary */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatTile label="Source" value={summary.source} />
          <StatTile label="Stores" value={String(summary.num_stores)} />
          <StatTile label="SKUs" value={String(summary.num_skus)} />
          <StatTile label="History Days" value={`${summary.num_days}d`} />
          <StatTile
            label="Total Rows"
            value={summary.total_rows.toLocaleString()}
          />
          <StatTile
            label="Total Revenue"
            value={`$${Math.round(summary.total_revenue).toLocaleString()}`}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Synthetic Generator Card */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Synthetic Multi-Store Retail Generator
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Creates weekly & annual seasonality, promo spikes, Gamma-Poisson demand, and realistic stock imbalances.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs">
            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Stores ({numStores})
              </span>
              <input
                type="range"
                min={3}
                max={10}
                value={numStores}
                onChange={(e) => setNumStores(Number(e.target.value))}
                className="mt-2 w-full accent-indigo-600"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                SKUs ({numSkus})
              </span>
              <input
                type="range"
                min={4}
                max={16}
                value={numSkus}
                onChange={(e) => setNumSkus(Number(e.target.value))}
                className="mt-2 w-full accent-indigo-600"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                History Days ({numDays})
              </span>
              <input
                type="range"
                min={120}
                max={730}
                step={15}
                value={numDays}
                onChange={(e) => setNumDays(Number(e.target.value))}
                className="mt-2 w-full accent-indigo-600"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Random Seed
              </span>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value))}
                className="mt-1.5 w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-lg px-3 py-1.5 text-sm tabular-nums"
              />
            </label>
          </div>

          <button
            onClick={handleGenerate}
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            Generate Dataset & Retrain Pipeline
          </button>
        </div>

        {/* Drag-and-Drop CSV Upload Card */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Upload Custom Retail CSV
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Required: <code>date, store_id, sku_id, sales</code>. Optional:{" "}
              <code>price, promo, on_hand, lead_time_days, category, store_name, sku_name</code>.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
              dragOver
                ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30"
                : "border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30"
            }`}
          >
            <UploadCloud className="w-8 h-8 text-indigo-600 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Drag & drop your CSV file here
            </p>
            <p className="text-xs text-slate-400 mt-1 mb-4">
              Automatically fills gaps, aligns inventory snapshot, and retrains ML models
            </p>
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer">
              {busy ? "Processing..." : "Browse CSV File"}
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload(file);
                }}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 shadow-2xs">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        {label}
      </div>
      <div className="mt-1 text-sm font-bold text-slate-900 dark:text-white truncate tabular-nums">
        {value}
      </div>
    </div>
  );
}
