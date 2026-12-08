import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FunnelResult } from "@/api/types";
import { fmtCompact, fmtInt, fmtPct } from "@/lib/format";
import { tooltipStyle } from "./palette";

export function FunnelChart({ result, height = 280 }: { result: FunnelResult; height?: number }) {
  const data = result.steps.map((s) => ({
    name: s.label || `Step ${s.index + 1}`,
    converted: s.count,
    dropped: s.index === 0 ? 0 : Math.max(0, s.dropoff),
    conv: s.conversion_from_start,
  }));
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} interval={0} tickFormatter={(v: string) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)} />
          <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => fmtCompact(v)} />
          <Tooltip {...tooltipStyle} formatter={(v, n) => [fmtInt(Number(v)), n === "converted" ? "Reached step" : "Dropped off"]} />
          <Bar dataKey="converted" stackId="f" fill="var(--chart-1)" radius={[0, 0, 0, 0]} maxBarSize={90} isAnimationActive={false}>
            <LabelList
              dataKey="conv"
              position="top"
              formatter={(v: unknown) => fmtPct(typeof v === "number" ? v : null)}
              className="fill-foreground text-[11px] font-medium"
            />
          </Bar>
          <Bar dataKey="dropped" stackId="f" fill="var(--chart-1)" fillOpacity={0.18} radius={[3, 3, 0, 0]} maxBarSize={90} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
