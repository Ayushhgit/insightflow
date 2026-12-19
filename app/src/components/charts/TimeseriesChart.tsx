import { useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtBucket, fmtCompact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CHART_COLORS, tooltipStyle } from "./palette";

export interface Series {
  key: string;
  label: string;
  color?: string;
  format?: (v: number) => string;
  /** Comparison series (previous period): dashed, no fill, not toggleable. */
  dashed?: boolean;
}

export function TimeseriesChart({
  data,
  series,
  xKey = "date",
  interval = "day",
  height = 260,
  variant = "area",
  toggle = true,
  yFormat = fmtCompact,
  yWidth = 40,
}: {
  data: Record<string, unknown>[];
  series: Series[];
  xKey?: string;
  interval?: string;
  height?: number;
  variant?: "area" | "line";
  toggle?: boolean;
  yFormat?: (v: number) => string;
  /** Y-axis label width in px; widen for labels with units. */
  yWidth?: number;
}) {
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const active = series.filter((s) => !hidden[s.key]);
  const toggleable = series.filter((s) => !s.dashed);
  // Few buckets: show the points so a single day doesn't read as a trend line.
  const dots = data.length <= 14;
  const fmtFor = (name: string) => series.find((s) => s.label === name || s.key === name)?.format ?? yFormat;

  const common = {
    data,
    // Room for half of the last label, which is centered under the last point. "12:00 PM" is longer than "Dec 17".
    margin: { top: 8, right: interval === "hour" ? 32 : 22, left: 0, bottom: 0 },
  };
  const axes = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis
        dataKey={xKey}
        tickFormatter={(v: string) => fmtBucket(String(v), interval)}
        tickLine={false}
        axisLine={false}
        minTickGap={24}
        tickMargin={6}
      />
      <YAxis
        tickFormatter={(v: number) => yFormat(v)}
        tickLine={false}
        axisLine={false}
        width={yWidth}
        allowDecimals={false}
      />
      <Tooltip
        {...tooltipStyle}
        labelFormatter={(v) => fmtBucket(String(v), interval)}
        formatter={(v, name) => [fmtFor(String(name))(Number(v)), name]}
      />
    </>
  );

  return (
    <div>
      {toggle && toggleable.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {toggleable.map((s) => {
            const i = series.indexOf(s);
            const color = s.color ?? CHART_COLORS[i % CHART_COLORS.length];
            const off = !!hidden[s.key];
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={!off}
                onClick={() => setHidden((h) => ({ ...h, [s.key]: !h[s.key] }))}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[12.5px] font-medium transition-colors hover:bg-muted",
                  off && "text-muted-foreground line-through decoration-muted-foreground/50",
                )}
              >
                <span className="size-2 rounded-full" style={{ background: off ? "var(--muted-foreground)" : color }} />
                {s.label}
              </button>
            );
          })}
        </div>
      )}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {variant === "area" ? (
            <AreaChart {...common}>
              {axes}
              {active.map((s) => {
                const i = series.indexOf(s);
                const color = s.color ?? CHART_COLORS[i % CHART_COLORS.length];
                return (
                  <Area
                    key={s.key}
                    type="linear"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.dashed ? "var(--chart-prev)" : color}
                    strokeWidth={s.dashed ? 1.5 : 2}
                    strokeDasharray={s.dashed ? "4 4" : undefined}
                    fill={s.dashed ? "transparent" : color}
                    fillOpacity={s.dashed ? 0 : active.filter((x) => !x.dashed).length > 1 ? 0.04 : 0.08}
                    dot={dots && !s.dashed ? { r: 2.5, strokeWidth: 0, fill: color } : false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                    connectNulls
                    isAnimationActive={false}
                  />
                );
              })}
            </AreaChart>
          ) : (
            <LineChart {...common}>
              {axes}
              {active.map((s) => {
                const i = series.indexOf(s);
                const color = s.color ?? CHART_COLORS[i % CHART_COLORS.length];
                return (
                  <Line
                    key={s.key}
                    type="linear"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.dashed ? "var(--chart-prev)" : color}
                    strokeWidth={s.dashed ? 1.5 : 2}
                    strokeDasharray={s.dashed ? "4 4" : undefined}
                    dot={dots && !s.dashed ? { r: 2.5, strokeWidth: 0, fill: color } : false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                    connectNulls
                    isAnimationActive={false}
                  />
                );
              })}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
