import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, Download } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadCsv } from "@/lib/csv";
import { cn, isNum } from "@/lib/utils";
import { EmptyState, ErrorState, LoadingRows } from "./StateViews";

type CellValue = string | number | boolean | null | undefined;

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** CSV header text (defaults to header when it is a string, else key). */
  csvHeader?: string;
  /** Raw value used for sorting, CSV export and bar sizing. */
  value?: (row: T) => CellValue;
  /** Custom renderer. */
  cell?: (row: T) => ReactNode;
  align?: "left" | "right";
  className?: string;
  sortable?: boolean;
  /** Draw a proportional background bar (numeric columns). */
  bar?: boolean;
}

function rawValue<T>(col: Column<T>, row: T): CellValue {
  if (col.value) return col.value(row);
  const v = (row as Record<string, unknown>)[col.key];
  if (v === null || v === undefined) return v as null | undefined;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return JSON.stringify(v);
}

export interface DataTableProps<T> {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  rows: T[] | undefined;
  columns: Column<T>[];
  exportName?: string;
  rowKey?: (row: T, i: number) => string;
  onRowClick?: (row: T) => void;
  rowLabel?: (row: T) => string;
  initialSort?: { key: string; dir: "asc" | "desc" };
  pageSize?: number;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: ReactNode;
  bare?: boolean;
  className?: string;
  selectedKey?: string | null;
  /** Disable client sorting (server-sorted tables). */
  manualSort?: boolean;
  dense?: boolean;
}

export function DataTable<T>({
  title,
  description,
  actions,
  rows,
  columns,
  exportName,
  rowKey,
  onRowClick,
  rowLabel,
  initialSort,
  pageSize = 10,
  loading,
  error,
  onRetry,
  emptyTitle = "No data for this period",
  emptyDescription = "Try widening the date range or removing filters.",
  bare,
  className,
  selectedKey,
  manualSort,
}: DataTableProps<T>) {
  const [sort, setSort] = useState(initialSort ?? null);
  const [limit, setLimit] = useState(pageSize);
  const data = useMemo(() => rows ?? [], [rows]);

  const sorted = useMemo(() => {
    if (!sort || manualSort) return data;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return data;
    const out = [...data];
    out.sort((a, b) => {
      const va = rawValue(col, a);
      const vb = rawValue(col, b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const cmp = isNum(va) && isNum(vb) ? va - vb : String(va).localeCompare(String(vb));
      return sort.dir === "asc" ? cmp : -cmp;
    });
    return out;
  }, [data, sort, columns, manualSort]);

  const maxes = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of columns) {
      if (!c.bar) continue;
      m[c.key] = Math.max(0, ...data.map((r) => Number(rawValue(c, r)) || 0));
    }
    return m;
  }, [columns, data]);

  const exportCsv = () => {
    const headers = columns.map((c) => c.csvHeader ?? (typeof c.header === "string" ? c.header : c.key));
    downloadCsv(
      `${exportName ?? "export"}-${new Date().toISOString().slice(0, 10)}`,
      headers,
      sorted.map((r) => columns.map((c) => rawValue(c, r))),
    );
  };

  const visible = sorted.slice(0, limit);
  const hasData = data.length > 0;

  const body = (
    <>
      {loading && !hasData ? (
        <div className="px-5 pb-4">
          <LoadingRows rows={6} />
        </div>
      ) : error && !hasData ? (
        <ErrorState error={error} onRetry={onRetry} compact />
      ) : !hasData ? (
        <EmptyState title={emptyTitle} description={emptyDescription} compact />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((c) => {
                  const sortable = !manualSort && c.sortable !== false;
                  const active = sort?.key === c.key;
                  return (
                    <TableHead
                      key={c.key}
                      className={cn("group/th", c.align === "right" && "text-right", c.className)}
                      aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 hover:text-foreground",
                            c.align === "right" && "flex-row-reverse",
                          )}
                          onClick={() =>
                            setSort((s) =>
                              s?.key === c.key
                                ? { key: c.key, dir: s.dir === "desc" ? "asc" : "desc" }
                                : { key: c.key, dir: "desc" },
                            )
                          }
                        >
                          {c.header}
                          {active ? (
                            sort!.dir === "asc" ? (
                              <ArrowUp className="size-3" />
                            ) : (
                              <ArrowDown className="size-3" />
                            )
                          ) : (
                            <ChevronsUpDown className="size-3 opacity-0 group-hover/th:opacity-40" />
                          )}
                        </button>
                      ) : (
                        c.header
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r, i) => {
                const key = rowKey ? rowKey(r, i) : String(i);
                return (
                  <TableRow
                    key={key}
                    data-state={selectedKey === key ? "selected" : undefined}
                    className={cn(onRowClick && "cursor-pointer")}
                    onClick={onRowClick ? () => onRowClick(r) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onRowClick(r);
                            }
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                    aria-label={onRowClick && rowLabel ? rowLabel(r) : undefined}
                  >
                    {columns.map((c) => {
                      const content = c.cell ? c.cell(r) : String(rawValue(c, r) ?? "—");
                      const max = maxes[c.key];
                      const v = c.bar ? Number(rawValue(c, r)) || 0 : 0;
                      return (
                        <TableCell
                          key={c.key}
                          className={cn(c.align === "right" && "text-right", c.className)}
                        >
                          {c.bar && max > 0 ? (
                            <span className={cn("flex items-center gap-3", c.align === "right" && "justify-end")}>
                              <span aria-hidden className="hidden h-1 w-20 shrink-0 overflow-hidden rounded-full bg-muted sm:block">
                                <span className="block h-full rounded-full bg-primary/70" style={{ width: `${Math.max(3, (v / max) * 100)}%` }} />
                              </span>
                              <span className="min-w-8">{content}</span>
                            </span>
                          ) : (
                            content
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {sorted.length > limit && (
            <div className="flex items-center justify-center border-t py-1.5">
              <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + Math.max(pageSize, 25))}>
                Show more ({sorted.length - limit} remaining)
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );

  const exportBtn = exportName ? (
    <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!hasData} title="Export loaded rows as CSV">
      <Download /> Export
    </Button>
  ) : null;

  if (bare) {
    return (
      <div className={className}>
        {(exportBtn || actions) && (
          <div className="flex justify-end gap-1 px-2 pb-1">
            {actions}
            {exportBtn}
          </div>
        )}
        {body}
      </div>
    );
  }

  return (
    <Card className={cn("overflow-hidden", className)}>
      {(title || exportBtn || actions) && (
        <CardHeader className="items-center">
          <div className="min-w-0">
            {title && <CardTitle>{title}</CardTitle>}
            {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {actions}
            {exportBtn}
          </div>
        </CardHeader>
      )}
      {body}
    </Card>
  );
}
