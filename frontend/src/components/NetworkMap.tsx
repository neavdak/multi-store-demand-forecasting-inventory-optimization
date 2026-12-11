import { useMemo, useState } from "react";
import type { NetworkNode, RebalancingRoute } from "../types/api";

interface NetworkMapProps {
  nodes: NetworkNode[];
  routes: RebalancingRoute[];
}

export function NetworkMap({ nodes, routes }: NetworkMapProps) {
  const [filterType, setFilterType] = useState<"all" | "warehouse" | "store">("all");
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const visibleRoutes = useMemo(
    () =>
      routes.filter(
        (r) => filterType === "all" || r.source_type === filterType
      ),
    [routes, filterType]
  );

  // Project lat/lon into 680x300 SVG coordinates
  const projected = useMemo(() => {
    if (nodes.length === 0) return new Map<string, { x: number; y: number; node: NetworkNode }>();
    const lats = nodes.map((n) => n.lat);
    const lons = nodes.map((n) => n.lon);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    const spanLat = Math.max(0.5, maxLat - minLat);
    const spanLon = Math.max(0.5, maxLon - minLon);

    const padX = 76;
    const padY = 48;
    const width = 680 - padX * 2;
    const height = 300 - padY * 2;

    const map = new Map<string, { x: number; y: number; node: NetworkNode }>();
    nodes.forEach((n) => {
      const x = padX + ((n.lon - minLon) / spanLon) * width;
      const y = padY + (1 - (n.lat - minLat) / spanLat) * height;
      map.set(n.id, { x, y, node: n });
    });
    return map;
  }, [nodes]);

  // Aggregate parallel routes between identical (source_id, dest_id) pairs
  const aggregatedArcs = useMemo(() => {
    const agg = new Map<
      string,
      {
        source_id: string;
        dest_id: string;
        source_type: "warehouse" | "store";
        total_units: number;
        total_savings: number;
        sku_count: number;
      }
    >();
    for (const r of visibleRoutes) {
      const key = `${r.source_id}__${r.dest_id}`;
      const existing = agg.get(key);
      if (existing) {
        existing.total_units += r.units;
        existing.total_savings += r.net_savings;
        existing.sku_count += 1;
      } else {
        agg.set(key, {
          source_id: r.source_id,
          dest_id: r.dest_id,
          source_type: r.source_type,
          total_units: r.units,
          total_savings: r.net_savings,
          sku_count: 1,
        });
      }
    }
    return Array.from(agg.values());
  }, [visibleRoutes]);

  const maxUnits = Math.max(1, ...aggregatedArcs.map((a) => a.total_units));
  const hoveredNode = hoveredNodeId ? projected.get(hoveredNodeId)?.node : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Interactive Geo-Network Flow Map
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Animated transfer arcs sized by volume · Hover any store or warehouse hub for stock details
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-[11px]">
          {(
            [
              { id: "all", label: "All Flows" },
              { id: "warehouse", label: "Warehouse → Store" },
              { id: "store", label: "Lateral Store ↔ Store" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => setFilterType(f.id)}
              className={`px-2.5 py-1 rounded-full border font-medium cursor-pointer ${
                filterType === f.id
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-indigo-600 dark:border-indigo-600"
                  : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
        <svg viewBox="0 0 680 300" className="w-full h-[300px] block">
          <defs>
            <pattern
              id="netgrid"
              width="32"
              height="32"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 32 0 L 0 0 0 32"
                fill="none"
                stroke="#1e293b"
                strokeWidth="0.7"
              />
            </pattern>
            <marker
              id="arrow-wh"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
            </marker>
            <marker
              id="arrow-lat"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#fbbf24" />
            </marker>
          </defs>

          <rect width="680" height="300" fill="url(#netgrid)" />

          {/* Directional curved transfer arcs */}
          {aggregatedArcs.map((arc) => {
            const src = projected.get(arc.source_id);
            const dst = projected.get(arc.dest_id);
            if (!src || !dst) return null;

            const mx = (src.x + dst.x) / 2;
            const my = (src.y + dst.y) / 2;
            const dx = dst.x - src.x;
            const dy = dst.y - src.y;
            // Subtle perpendicular curve offset
            const cx = mx - dy * 0.14;
            const cy = my + dx * 0.14;

            const strokeW = 1.5 + (arc.total_units / maxUnits) * 3.5;
            const isWh = arc.source_type === "warehouse";
            const strokeColor = isWh ? "#818cf8" : "#fbbf24";
            const highlighted =
              !hoveredNodeId ||
              hoveredNodeId === arc.source_id ||
              hoveredNodeId === arc.dest_id;

            return (
              <g key={`${arc.source_id}-${arc.dest_id}`} opacity={highlighted ? 0.92 : 0.2}>
                <path
                  d={`M ${src.x} ${src.y} Q ${cx} ${cy} ${dst.x} ${dst.y}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeDasharray="6 6"
                  className="animate-dashflow"
                  markerEnd={isWh ? "url(#arrow-wh)" : "url(#arrow-lat)"}
                />
                <text
                  x={cx}
                  y={cy - 4}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize="9"
                  fontWeight="600"
                >
                  {arc.total_units}u
                </text>
              </g>
            );
          })}

          {/* Warehouse & Store Nodes */}
          {Array.from(projected.values()).map(({ x, y, node }) => {
            const isWh = node.node_type === "warehouse";
            const hasRiskAfter = node.after_risk_skus > 0;
            const hadRiskBefore = node.before_risk_skus > 0;
            const fill = isWh
              ? "#4f46e5"
              : hasRiskAfter
              ? "#e11d48"
              : hadRiskBefore
              ? "#10b981"
              : "#0ea5e9";

            return (
              <g
                key={node.id}
                transform={`translate(${x}, ${y})`}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                className="cursor-pointer"
              >
                <circle
                  r={isWh ? 14 : 10}
                  fill={fill}
                  stroke="#f8fafc"
                  strokeWidth={2}
                />
                <text
                  y={isWh ? 24 : 20}
                  textAnchor="middle"
                  fill="#f1f5f9"
                  fontSize="10"
                  fontWeight="600"
                >
                  {isWh ? "Central DC" : `${node.id} · ${node.name.split(" ")[0]}`}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Legend & Hover Inspector */}
        <div className="px-4 py-2.5 bg-slate-900/95 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" /> Warehouse Flow
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Lateral Transfer
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Risk Resolved
            </span>
          </div>

          {hoveredNode ? (
            <div className="text-slate-200 tabular-nums font-medium">
              <strong>{hoveredNode.name}</strong> ({hoveredNode.region}):{" "}
              {hoveredNode.before_units.toLocaleString()} →{" "}
              {hoveredNode.after_units.toLocaleString()} units
              {hoveredNode.node_type === "store" &&
                ` · Cover ${hoveredNode.before_avg_cover_days}d → ${hoveredNode.after_avg_cover_days}d · Risk ${hoveredNode.before_risk_skus} → ${hoveredNode.after_risk_skus}`}
            </div>
          ) : (
            <div className="text-slate-400">
              {aggregatedArcs.length} active corridor(s) rendered
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
