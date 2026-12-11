import type { ReactNode } from "react";

interface KpiCardProps {
  title: string;
  value: string;
  subtitle?: string;
  delta?: {
    label: string;
    tone: "good" | "bad" | "neutral";
  };
  icon?: ReactNode;
  accent?: "indigo" | "emerald" | "amber" | "rose" | "slate";
}

const ACCENT_RING: Record<NonNullable<KpiCardProps["accent"]>, string> = {
  indigo: "border-t-2 border-t-indigo-600 dark:border-t-indigo-500",
  emerald: "border-t-2 border-t-emerald-600 dark:border-t-emerald-500",
  amber: "border-t-2 border-t-amber-500",
  rose: "border-t-2 border-t-rose-600 dark:border-t-rose-500",
  slate: "border-t-2 border-t-slate-400",
};

const DELTA_STYLE = {
  good: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  bad: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
  neutral:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

export function KpiCard({
  title,
  value,
  subtitle,
  delta,
  icon,
  accent = "indigo",
}: KpiCardProps) {
  return (
    <div
      className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-4 flex flex-col justify-between transition-colors ${ACCENT_RING[accent]}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
        </span>
        {icon && <span className="text-slate-400 dark:text-slate-500">{icon}</span>}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2 flex-wrap">
        <span className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
          {value}
        </span>
        {delta && (
          <span
            className={`text-xs font-semibold px-2 py-0.5 rounded-full border tabular-nums ${DELTA_STYLE[delta.tone]}`}
          >
            {delta.label}
          </span>
        )}
      </div>
      {subtitle && (
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {subtitle}
        </p>
      )}
    </div>
  );
}
