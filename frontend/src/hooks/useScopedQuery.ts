import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Scope } from "@/api/endpoints";
import { useWorkspace } from "./useWorkspace";

/**
 * Analytics query bound to the global workspace scope (project, date range,
 * filters). Query keys always include every scope dimension.
 */
export function useScopedQuery<T>(
  name: string,
  fn: (scope: Scope) => Promise<T>,
  extraKey: readonly unknown[] = [],
  options: { enabled?: boolean; refetchInterval?: number | false } = {},
) {
  const { scope } = useWorkspace();
  return useQuery({
    queryKey: ["analytics", name, scope.projectId, scope.from, scope.to, JSON.stringify(scope.filters), ...extraKey],
    queryFn: () => fn(scope),
    enabled: !!scope.projectId && (options.enabled ?? true),
    placeholderData: keepPreviousData,
    refetchInterval: options.refetchInterval,
  });
}
