import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtCompact } from "@/lib/format";
import { CHART_COLORS, tooltipStyle } from "./palette";

export function SimpleBarChart({
  data,
  xKey,
  yKey,
  yKeys,
  height = 220,
  color = CHART_COLORS[0],
  colors,
  xFormat,
  yFormat = fmtCompact,
  valueLabel,
  horizontal,
}: {
  data: Record<string, unknown>[];
  xKey: string;
  yKey?: string;
  yKeys?: { key: string; label: string }[];
  height?: number;
  color?: string;
  /** Per-bar color (single series). */
  colors?: string[];
  xFormat?: (v: string) => string;
  yFormat?: (v: number) => string;
  valueLabel?: string;
  horizontal?: boolean;
}) {
  const series = yKeys ?? (yKey ? [{ key: yKey, label: valueLabel ?? yKey }] : []);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={!!horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" allowDecimals={false} tickFormatter={(v: number) => yFormat(v)} tickLine={false} axisLine={false} />
              <YAxis
                type="category"
                dataKey={xKey}
                width={110}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: string) => (xFormat ? xFormat(String(v)) : String(v))}
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey={xKey}
                tickLine={false}
                axisLine={false}
                tickMargin={6}
                tickFormatter={(v: string) => (xFormat ? xFormat(String(v)) : String(v))}
              />
              <YAxis allowDecimals={false} tickFormatter={(v: number) => yFormat(v)} tickLine={false} axisLine={false} width={40} />
            </>
          )}
          <Tooltip
            {...tooltipStyle}
            labelFormatter={(v) => (xFormat ? xFormat(String(v)) : String(v))}
            formatter={(v, name) => [yFormat(Number(v)), name]}
          />
          {series.map((s, si) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={series.length > 1 ? CHART_COLORS[si % CHART_COLORS.length] : color}
              radius={horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0]}
              maxBarSize={42}
              isAnimationActive={false}
            >
              {colors && series.length === 1 && data.map((_, i) => <Cell key={i} fill={colors[i % colors.length]} />)}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
