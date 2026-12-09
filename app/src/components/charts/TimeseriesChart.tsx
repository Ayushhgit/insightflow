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
}: {
  data: Record<string, unknown>[];
  series: Series[];
  xKey?: string;
  interval?: string;
  height?: number;
  variant?: "area" | "line";
  toggle?: boolean;
  yFormat?: (v: number) => string;
}) {
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const active = series.filter((s) => !hidden[s.key]);
  const fmtFor = (name: string) => series.find((s) => s.label === name || s.key === name)?.format ?? yFormat;

  const common = {
    data,
    margin: { top: 8, right: 8, left: 0, bottom: 0 },
  };
  const axes = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="3 3" />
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
        width={44}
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
      {toggle && series.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {series.map((s, i) => {
            const color = s.color ?? CHART_COLORS[i % CHART_COLORS.length];
            const off = !!hidden[s.key];
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={!off}
                onClick={() => setHidden((h) => ({ ...h, [s.key]: !h[s.key] }))}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition",
                  off ? "text-muted-foreground opacity-60" : "bg-card",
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
              <defs>
                {series.map((s, i) => (
                  <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={s.color ?? CHART_COLORS[i % CHART_COLORS.length]} stopOpacity={0.22} />
                    <stop offset="100%" stopColor={s.color ?? CHART_COLORS[i % CHART_COLORS.length]} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              {axes}
              {active.map((s) => {
                const i = series.indexOf(s);
                const color = s.color ?? CHART_COLORS[i % CHART_COLORS.length];
                return (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={color}
                    strokeWidth={1.75}
                    fill={`url(#grad-${s.key})`}
                    dot={false}
                    activeDot={{ r: 3 }}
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
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={color}
                    strokeWidth={1.75}
                    dot={false}
                    activeDot={{ r: 3 }}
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
