export const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

export const tooltipStyle = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    fontSize: 13,
    color: "var(--popover-foreground)",
    boxShadow: "0 8px 24px -8px rgb(0 0 0 / 0.25)",
    padding: "6px 10px",
  },
  labelStyle: { color: "var(--muted-foreground)", marginBottom: 2, fontSize: 12 },
  itemStyle: { padding: 0, color: "var(--popover-foreground)" },
} as const;
