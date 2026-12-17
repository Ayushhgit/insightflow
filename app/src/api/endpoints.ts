import { stretchPassword } from "../../shared/kdf";
import * as engine from "@/engine";
import { api, type QueryValue } from "./client";
import type {
  AskResponse,
  ClickHeatmap,
  Dashboard,
  DeviceType,
  EngagementResponse,
  EventDefinition,
  EventDetailResponse,
  EventListResponse,
  Filter,
  FunnelRequest,
  FunnelResult,
  FunnelStep,
  HeatmapPage,
  InsightsResponse,
  InstallStatus,
  JourneysResponse,
  MeResponse,
  MovementHeatmap,
  OrganizationDetail,
  OrganizationSummary,
  OverviewResponse,
  PagesResponse,
  PerformanceResponse,
  Project,
  ProjectKind,
  ProjectSettings,
  ReplayResponse,
  RetentionResponse,
  Role,
  SavedFunnel,
  ScrollHeatmap,
  SessionDetailResponse,
  SessionsResponse,
  SnapshotResponse,
  TokenPair,
  TrafficResponse,
  User,
  Widget,
} from "./types";

/** Scope shared by every analytics query. */
export interface Scope {
  projectId: string;
  from: string;
  to: string;
  filters: Filter[];
}

export function scopeQuery(s: Scope, extra?: Record<string, QueryValue>): Record<string, QueryValue> {
  return {
    project_id: s.projectId,
    date_from: s.from,
    date_to: s.to,
    filters: s.filters.length ? JSON.stringify(s.filters) : undefined,
    ...extra,
  };
}

// ---------- Auth ----------
export const authApi = {
  // The password never leaves the browser: only a PBKDF2 key derived from it (and the email) is sent.
  login: async (email: string, password: string) =>
    api<TokenPair>("/auth/login", { method: "POST", body: { email, password: await stretchPassword(email, password) }, auth: false }),
  register: async (email: string, password: string, name: string) =>
    api<TokenPair>("/auth/register", { method: "POST", body: { email, password: await stretchPassword(email, password), name }, auth: false }),
  logout: (refresh_token: string) => api<void>("/auth/logout", { method: "POST", body: { refresh_token }, auth: false }),
  me: () => api<MeResponse>("/auth/me"),
  updateMe: (body: { name?: string }) => api<User>("/auth/me", { method: "PATCH", body }),
  changePassword: async (email: string, current: string, password: string) => {
    const [current_password, next] = await Promise.all([stretchPassword(email, current), stretchPassword(email, password)]);
    return api<User>("/auth/me", { method: "PATCH", body: { current_password, password: next } });
  },
};

// ---------- Organizations ----------
export const orgApi = {
  list: () => api<OrganizationSummary[]>("/organizations"),
  create: (name: string) => api<OrganizationSummary>("/organizations", { method: "POST", body: { name } }),
  get: (id: string) => api<OrganizationDetail>(`/organizations/${id}`),
  addMember: (id: string, email: string, role: Role) =>
    api<{ status: "added" | "invited" }>(`/organizations/${id}/members`, { method: "POST", body: { email, role } }),
  updateMember: (id: string, userId: string, role: Role) =>
    api<unknown>(`/organizations/${id}/members/${userId}`, { method: "PATCH", body: { role } }),
  removeMember: (id: string, userId: string) =>
    api<void>(`/organizations/${id}/members/${userId}`, { method: "DELETE" }),
  revokeInvitation: (id: string, invitationId: string) =>
    api<void>(`/organizations/${id}/invitations/${invitationId}`, { method: "DELETE" }),
};

// ---------- Projects ----------
export const projectApi = {
  list: (organizationId?: string) =>
    api<Project[]>("/projects", { query: { organization_id: organizationId } }),
  /** `domain` is a website's domain, or an app's bundle id (which may be empty). */
  create: (organization_id: string, kind: ProjectKind, name: string, domain: string) =>
    api<Project>("/projects", { method: "POST", body: { organization_id, kind, name, domain } }),
  get: (id: string) => api<Project>(`/projects/${id}`),
  update: async (id: string, body: { name?: string; domain?: string; settings?: Partial<ProjectSettings> }) => {
    const p = await api<Project>(`/projects/${id}`, { method: "PATCH", body });
    engine.invalidate(id, "settings");
    return p;
  },
  remove: (id: string) => api<void>(`/projects/${id}`, { method: "DELETE" }),
  rotateKey: (id: string) => api<Project>(`/projects/${id}/tracking-key`, { method: "POST" }),
  installStatus: (id: string) => api<InstallStatus>(`/projects/${id}/install-status`),
  deleteData: async (id: string, body: { visitor_id?: string; user_id?: string }) => {
    const r = await api<{ status: string }>(`/projects/${id}/data/delete`, { method: "POST", body });
    engine.invalidate(id, "data");
    return r;
  },

  eventDefinitions: (id: string) => api<EventDefinition[]>(`/projects/${id}/event-definitions`),
  createEventDefinition: (
    id: string,
    body: { name: string; display_name?: string; description?: string; is_conversion: boolean },
  ) => api<EventDefinition>(`/projects/${id}/event-definitions`, { method: "POST", body }).finally(() => engine.invalidate(id, "settings")),
  deleteEventDefinition: (id: string, defId: string) =>
    api<void>(`/projects/${id}/event-definitions/${defId}`, { method: "DELETE" }).finally(() => engine.invalidate(id, "settings")),

  funnels: (id: string) => api<SavedFunnel[]>(`/projects/${id}/funnels`),
  createFunnel: (id: string, body: { name: string; steps: FunnelStep[]; window_days: number }) =>
    api<SavedFunnel>(`/projects/${id}/funnels`, { method: "POST", body }),
  updateFunnel: (id: string, funnelId: string, body: { name: string; steps: FunnelStep[]; window_days: number }) =>
    api<SavedFunnel>(`/projects/${id}/funnels/${funnelId}`, { method: "PUT", body }),
  deleteFunnel: (id: string, funnelId: string) => api<void>(`/projects/${id}/funnels/${funnelId}`, { method: "DELETE" }),

  dashboards: (id: string) => api<Dashboard[]>(`/projects/${id}/dashboards`),
  dashboard: (id: string, dashboardId: string) => api<Dashboard>(`/projects/${id}/dashboards/${dashboardId}`),
  createDashboard: (id: string, body: { name: string; widgets: Widget[] }) =>
    api<Dashboard>(`/projects/${id}/dashboards`, { method: "POST", body }),
  updateDashboard: (id: string, dashboardId: string, body: { name: string; widgets: Widget[] }) =>
    api<Dashboard>(`/projects/${id}/dashboards/${dashboardId}`, { method: "PUT", body }),
  deleteDashboard: (id: string, dashboardId: string) =>
    api<void>(`/projects/${id}/dashboards/${dashboardId}`, { method: "DELETE" }),
};

// ---------- Analytics ----------
// Computed in the browser by the analytics engine (src/engine) from the project's session records.
type SessionParams = Record<string, QueryValue>;

export const analyticsApi = {
  overview: (s: Scope, compare = true): Promise<OverviewResponse> => engine.fromScope(s).overview(compare),
  traffic: (s: Scope): Promise<TrafficResponse> => engine.fromScope(s).traffic(),
  pages: (s: Scope): Promise<PagesResponse> => engine.fromScope(s).pages(),
  engagement: (s: Scope): Promise<EngagementResponse> => engine.fromScope(s).engagement(),
  events: (s: Scope): Promise<EventListResponse> => engine.fromScope(s).events(),
  event: (s: Scope, event: string): Promise<EventDetailResponse> => engine.fromScope(s).event(event),
  sessions: (s: Scope, params: SessionParams): Promise<SessionsResponse> => engine.fromScope(s).sessions(params),
  session: (projectId: string, sessionId: string): Promise<SessionDetailResponse> => engine.sessionOf(projectId, sessionId),
  replay: (projectId: string, sessionId: string): Promise<ReplayResponse> => engine.replayOf(projectId, sessionId),
  savedFunnel: (s: Scope, funnelId: string): Promise<FunnelResult> => engine.savedFunnelFor(s, funnelId),
  computeFunnel: (body: FunnelRequest): Promise<FunnelResult> => engine.funnelFor(body),
  retention: (s: Scope, params: { interval: string; identity: string; periods?: number }): Promise<RetentionResponse> =>
    engine.fromScope(s).retention(params.interval, params.identity, params.periods),
  journeys: (s: Scope, params: { page?: string; steps?: number }): Promise<JourneysResponse> =>
    engine.fromScope(s).journeys(params.page || null, params.steps),
  performance: (s: Scope): Promise<PerformanceResponse> => engine.fromScope(s).performance(),
};

// ---------- Heatmaps ----------
/** Heatmaps use the date range only (no filters). */
export const heatmapApi = {
  pages: (s: Scope, device: DeviceType): Promise<HeatmapPage[]> => engine.fromScope(s).heatmapPages(engine.device(device)),
  clicks: (s: Scope, path: string, device: DeviceType): Promise<ClickHeatmap> => engine.fromScope(s).clicks(path, engine.device(device)),
  scrolls: (s: Scope, path: string, device: DeviceType): Promise<ScrollHeatmap> => engine.fromScope(s).scrolls(path, engine.device(device)),
  movement: (s: Scope, path: string, device: DeviceType): Promise<MovementHeatmap> => engine.fromScope(s).movement(path, engine.device(device)),
  snapshot: (s: Scope, path: string, device: DeviceType): Promise<SnapshotResponse> => engine.fromScope(s).snapshot(path, engine.device(device)),
};

// ---------- AI ----------
export const aiApi = {
  ask: (body: { project_id: string; question: string; date_from?: string; date_to?: string }): Promise<AskResponse> => engine.askQuestion(body),
  insights: (projectId: string, from: string, to: string): Promise<InsightsResponse> => engine.insightsFor(projectId, from, to),
};
