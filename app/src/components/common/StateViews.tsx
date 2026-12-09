import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { AlertTriangle, Inbox, RefreshCw, WifiOff } from "lucide-react";
import { ApiError, errorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 text-center",
        compact ? "py-6" : "py-12",
        className,
      )}
    >
      <div className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-4">
        {icon ?? <Inbox />}
      </div>
      <div className="text-[13px] font-medium">{title}</div>
      {description && <div className="max-w-sm text-xs text-muted-foreground">{description}</div>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  className,
  compact,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
  compact?: boolean;
}) {
  const offline = error instanceof ApiError && error.status === 0;
  const forbidden = error instanceof ApiError && error.status === 403;
  return (
    <div
      role="alert"
      className={cn("flex flex-col items-center justify-center gap-2 text-center", compact ? "py-6" : "py-12", className)}
    >
      <div className="flex size-9 items-center justify-center rounded-full bg-destructive/10 text-destructive [&_svg]:size-4">
        {offline ? <WifiOff /> : <AlertTriangle />}
      </div>
      <div className="text-[13px] font-medium">
        {offline ? "API unreachable" : forbidden ? "You don't have access to this" : "Couldn't load this data"}
      </div>
      <div className="max-w-md text-xs text-muted-foreground break-words">{errorMessage(error)}</div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-1">
          <RefreshCw /> Retry
        </Button>
      )}
    </div>
  );
}

export function LoadingRows({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-2 py-2", className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-6" style={{ width: `${92 - ((i * 13) % 30)}%` }} />
      ))}
    </div>
  );
}

export function LoadingChart({ height = 240 }: { height?: number }) {
  return (
    <div className="flex items-end gap-1.5 px-1" style={{ height }} aria-busy="true" aria-label="Loading chart">
      {Array.from({ length: 24 }).map((_, i) => (
        <Skeleton key={i} className="flex-1 rounded-sm" style={{ height: `${25 + ((i * 37) % 60)}%` }} />
      ))}
    </div>
  );
}

/**
 * Renders loading / error / empty / data states for a query.
 */
export function QueryView<T>({
  query,
  loading,
  isEmpty,
  empty,
  children,
  compact,
}: {
  query: UseQueryResult<T>;
  loading?: ReactNode;
  isEmpty?: (d: T) => boolean;
  empty?: ReactNode;
  children: (data: T) => ReactNode;
  compact?: boolean;
}) {
  if (query.isPending) return <>{loading ?? <LoadingRows />}</>;
  if (query.isError && query.data === undefined)
    return <ErrorState error={query.error} onRetry={() => query.refetch()} compact={compact} />;
  const data = query.data as T;
  if (data === undefined || data === null)
    return <ErrorState error={new Error("Empty response from API")} onRetry={() => query.refetch()} compact={compact} />;
  if (isEmpty && isEmpty(data))
    return <>{empty ?? <EmptyState title="No data for this period" description="Try widening the date range or removing filters." compact={compact} />}</>;
  return (
    <div className={cn("transition-opacity", query.isFetching && query.isPlaceholderData && "opacity-60")}>
      {children(data)}
    </div>
  );
}

export function NotSupported({ title, description }: { title: string; description?: string }) {
  return (
    <div className="rounded-md border border-dashed px-4 py-6 text-center">
      <div className="text-[13px] font-medium">{title}</div>
      {description && <div className="mt-1 text-xs text-muted-foreground">{description}</div>}
    </div>
  );
}
