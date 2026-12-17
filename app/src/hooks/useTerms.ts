import { termsFor, type Terms } from "@/lib/terms";
import { useWorkspace } from "./useWorkspace";

/** Words for the selected project: pages and visitors, or screens and users. */
export function useTerms(): Terms {
  return termsFor(useWorkspace().project?.kind);
}
