import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { projectApi, type Scope } from "@/api/endpoints";
import { FILTER_KEYS, type Filter, type MeResponse, type Project, type Role } from "@/api/types";
import { isValidDay, presetRange, type RangePreset } from "@/lib/dates";

const LS_ORG = "if_last_org";
const LS_PROJECT = (org: string) => `if_last_project_${org}`;

/** Search params that travel with every in-app link. */
export const WORKSPACE_PARAMS = ["org", "project", "range", "from", "to", "f"] as const;

interface WorkspaceCtx {
  me: MeResponse;
  orgId: string | null;
  orgRole: Role | null;
  organizations: MeResponse["organizations"];
  projects: Project[];
  projectsLoading: boolean;
  projectsError: unknown;
  project: Project | null;
  projectId: string | null;
  preset: RangePreset;
  from: string;
  to: string;
  filters: Filter[];
  scope: Scope;
  setOrg: (id: string) => void;
  setProject: (id: string) => void;
  setRange: (preset: RangePreset, from?: string, to?: string) => void;
  setFilters: (f: Filter[]) => void;
  addFilter: (f: Filter) => void;
  removeFilter: (index: number) => void;
  /** Append preserved workspace params to an in-app path. */
  href: (path: string, extra?: Record<string, string>) => string;
}

const Ctx = createContext<WorkspaceCtx | null>(null);

function parseFilters(raw: string | null): Filter[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter(
      (f): f is Filter =>
        !!f &&
        typeof f === "object" &&
        (FILTER_KEYS as readonly string[]).includes((f as Filter).key) &&
        ["eq", "neq", "contains"].includes((f as Filter).op) &&
        typeof (f as Filter).value === "string",
    );
  } catch {
    return [];
  }
}

function lsGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function lsSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}

export function WorkspaceProvider({ me, children }: { me: MeResponse; children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const organizations = me.organizations ?? [];

  const urlOrg = params.get("org");
  const orgId = useMemo(() => {
    if (urlOrg && organizations.some((o) => o.id === urlOrg)) return urlOrg;
    const last = lsGet(LS_ORG);
    if (last && organizations.some((o) => o.id === last)) return last;
    return organizations[0]?.id ?? null;
  }, [urlOrg, organizations]);
  const orgRole = organizations.find((o) => o.id === orgId)?.role ?? null;

  const projectsQuery = useQuery({
    queryKey: ["projects", orgId],
    queryFn: () => projectApi.list(orgId ?? undefined),
    enabled: !!orgId,
  });
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);

  const urlProject = params.get("project");
  const project = useMemo(() => {
    if (!projects.length || !orgId) return null;
    const byUrl = urlProject ? projects.find((p) => p.id === urlProject) : undefined;
    if (byUrl) return byUrl;
    const last = lsGet(LS_PROJECT(orgId));
    return projects.find((p) => p.id === last) ?? projects[0];
  }, [projects, urlProject, orgId]);
  const projectId = project?.id ?? null;

  // Reflect resolved selection into the URL so links/bookmarks are stable.
  useEffect(() => {
    const next = new URLSearchParams(params);
    let changed = false;
    if (orgId && params.get("org") !== orgId) {
      next.set("org", orgId);
      changed = true;
    }
    if (projectId && params.get("project") !== projectId) {
      next.set("project", projectId);
      changed = true;
    }
    if (changed) setParams(next, { replace: true });
    if (orgId) lsSet(LS_ORG, orgId);
    if (orgId && projectId) lsSet(LS_PROJECT(orgId), projectId);
  }, [orgId, projectId, params, setParams]);

  const rawPreset = params.get("range") as RangePreset | null;
  const preset: RangePreset =
    rawPreset && ["today", "7d", "30d", "90d", "custom"].includes(rawPreset) ? rawPreset : "7d";
  const { from, to } = useMemo(() => {
    if (preset === "custom") {
      const f = params.get("from");
      const t = params.get("to");
      if (isValidDay(f) && isValidDay(t)) return f <= t ? { from: f, to: t } : { from: t, to: f };
      return presetRange("7d");
    }
    return presetRange(preset);
  }, [preset, params]);

  const rawFilters = params.get("f");
  const filters = useMemo(() => parseFilters(rawFilters), [rawFilters]);

  const update = useCallback(
    (mut: (p: URLSearchParams) => void, replace = false) => {
      setParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          mut(n);
          return n;
        },
        { replace },
      );
    },
    [setParams],
  );

  const setOrg = useCallback(
    (id: string) =>
      update((p) => {
        p.set("org", id);
        p.delete("project");
      }),
    [update],
  );
  const setProject = useCallback((id: string) => update((p) => p.set("project", id)), [update]);
  const setRange = useCallback(
    (pr: RangePreset, f?: string, t?: string) =>
      update((p) => {
        p.set("range", pr);
        if (pr === "custom" && f && t) {
          p.set("from", f);
          p.set("to", t);
        } else {
          p.delete("from");
          p.delete("to");
        }
      }),
    [update],
  );
  const setFilters = useCallback(
    (fs: Filter[]) =>
      update((p) => {
        if (fs.length) p.set("f", JSON.stringify(fs));
        else p.delete("f");
      }),
    [update],
  );
  const addFilter = useCallback(
    (f: Filter) => {
      const exists = filters.some((x) => x.key === f.key && x.op === f.op && x.value === f.value);
      if (!exists) setFilters([...filters, f]);
    },
    [filters, setFilters],
  );
  const removeFilter = useCallback((i: number) => setFilters(filters.filter((_, idx) => idx !== i)), [filters, setFilters]);

  const href = useCallback(
    (path: string, extra?: Record<string, string>) => {
      const q = new URLSearchParams();
      for (const k of WORKSPACE_PARAMS) {
        const v = params.get(k);
        if (v) q.set(k, v);
      }
      if (orgId) q.set("org", orgId);
      if (projectId) q.set("project", projectId);
      if (extra) for (const [k, v] of Object.entries(extra)) q.set(k, v);
      const [base, existing] = path.split("?");
      if (existing) new URLSearchParams(existing).forEach((v, k) => q.set(k, v));
      const s = q.toString();
      return s ? `${base}?${s}` : base;
    },
    [params, orgId, projectId],
  );

  const scope = useMemo<Scope>(() => ({ projectId: projectId ?? "", from, to, filters }), [projectId, from, to, filters]);

  const value: WorkspaceCtx = {
    me,
    orgId,
    orgRole,
    organizations,
    projects,
    projectsLoading: projectsQuery.isLoading,
    projectsError: projectsQuery.error,
    project,
    projectId,
    preset,
    from,
    to,
    filters,
    scope,
    setOrg,
    setProject,
    setRange,
    setFilters,
    addFilter,
    removeFilter,
    href,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWorkspace outside WorkspaceProvider");
  return c;
}

/** For pages rendered under <ProjectGate>: project is guaranteed. */
export function useProject(): Project {
  const { project } = useWorkspace();
  if (!project) throw new Error("useProject requires a selected project");
  return project;
}

const ROLE_RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };
export function hasRole(role: Role | null, min: Role) {
  return role ? ROLE_RANK[role] >= ROLE_RANK[min] : false;
}
