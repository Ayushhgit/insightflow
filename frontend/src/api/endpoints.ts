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
  login: (email: string, password: string) =>
    api<TokenPair>("/auth/login", { method: "POST", body: { email, password }, auth: false }),
  register: (email: string, password: string, name: string) =>
    api<TokenPair>("/auth/register", { method: "POST", body: { email, password, name }, auth: false }),
  logout: (refresh_token: string) => api<void>("/auth/logout", { method: "POST", body: { refresh_token }, auth: false }),
  me: () => api<MeResponse>("/auth/me"),
  updateMe: (body: { name?: string; password?: string; current_password?: string }) =>
    api<User>("/auth/me", { method: "PATCH", body }),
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
  create: (organization_id: string, name: string, domain: string) =>
    api<Project>("/projects", { method: "POST", body: { organization_id, name, domain } }),
  get: (id: string) => api<Project>(`/projects/${id}`),
  update: (id: string, body: { name?: string; domain?: string; settings?: Partial<ProjectSettings> }) =>
    api<Project>(`/projects/${id}`, { method: "PATCH", body }),
  remove: (id: string) => api<void>(`/projects/${id}`, { method: "DELETE" }),
  rotateKey: (id: string) => api<Project>(`/projects/${id}/tracking-key`, { method: "POST" }),
  installStatus: (id: string) => api<InstallStatus>(`/projects/${id}/install-status`),
  deleteData: (id: string, body: { visitor_id?: string; user_id?: string }) =>
    api<{ status: string }>(`/projects/${id}/data/delete`, { method: "POST", body }),

  eventDefinitions: (id: string) => api<EventDefinition[]>(`/projects/${id}/event-definitions`),
  createEventDefinition: (
    id: string,
    body: { name: string; display_name?: string; description?: string; is_conversion: boolean },
  ) => api<EventDefinition>(`/projects/${id}/event-definitions`, { method: "POST", body }),
  deleteEventDefinition: (id: string, defId: string) =>
    api<void>(`/projects/${id}/event-definitions/${defId}`, { method: "DELETE" }),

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
export const analyticsApi = {
  overview: (s: Scope, compare = true) =>
    api<OverviewResponse>("/analytics/overview", { query: scopeQuery(s, { compare }) }),
  traffic: (s: Scope) => api<TrafficResponse>("/analytics/traffic", { query: scopeQuery(s) }),
  pages: (s: Scope) => api<PagesResponse>("/analytics/pages", { query: scopeQuery(s) }),
  engagement: (s: Scope) => api<EngagementResponse>("/analytics/engagement", { query: scopeQuery(s) }),
  events: (s: Scope) => api<EventListResponse>("/analytics/events", { query: scopeQuery(s) }),
  event: (s: Scope, event: string) =>
    api<EventDetailResponse>("/analytics/events", { query: scopeQuery(s, { event }) }),
  sessions: (s: Scope, params: Record<string, QueryValue>) =>
    api<SessionsResponse>("/analytics/sessions", { query: scopeQuery(s, params) }),
  session: (projectId: string, sessionId: string) =>
    api<SessionDetailResponse>(`/analytics/sessions/${encodeURIComponent(sessionId)}`, {
      query: { project_id: projectId },
    }),
  replay: (projectId: string, sessionId: string) =>
    api<ReplayResponse>(`/analytics/replay/${encodeURIComponent(sessionId)}`, { query: { project_id: projectId } }),
  savedFunnel: (s: Scope, funnelId: string) =>
    api<FunnelResult>("/analytics/funnels", { query: scopeQuery(s, { funnel_id: funnelId }) }),
  computeFunnel: (body: FunnelRequest) => api<FunnelResult>("/analytics/funnels", { method: "POST", body }),
  retention: (s: Scope, params: { interval: string; identity: string; periods?: number }) =>
    api<RetentionResponse>("/analytics/retention", { query: scopeQuery(s, params) }),
  journeys: (s: Scope, params: { page?: string; steps?: number }) =>
    api<JourneysResponse>("/analytics/journeys", { query: scopeQuery(s, params) }),
  performance: (s: Scope) => api<PerformanceResponse>("/analytics/performance", { query: scopeQuery(s) }),
};

// ---------- Heatmaps ----------
/** Heatmap endpoints take only date params, path and device_type (no `filters`). */
const noFilters = (s: Scope): Scope => ({ ...s, filters: [] });

export const heatmapApi = {
  pages: (s: Scope, device: DeviceType) =>
    api<HeatmapPage[]>("/heatmaps/pages", { query: scopeQuery(noFilters(s), { device_type: device }) }),
  clicks: (s: Scope, path: string, device: DeviceType) =>
    api<ClickHeatmap>("/heatmaps/clicks", { query: scopeQuery(noFilters(s), { path, device_type: device }) }),
  scrolls: (s: Scope, path: string, device: DeviceType) =>
    api<ScrollHeatmap>("/heatmaps/scrolls", { query: scopeQuery(noFilters(s), { path, device_type: device }) }),
  movement: (s: Scope, path: string, device: DeviceType) =>
    api<MovementHeatmap>("/heatmaps/movement", { query: scopeQuery(noFilters(s), { path, device_type: device }) }),
  snapshot: (s: Scope, path: string, device: DeviceType) =>
    api<SnapshotResponse>("/heatmaps/snapshot", { query: scopeQuery(noFilters(s), { path, device_type: device }) }),
};

// ---------- AI ----------
export const aiApi = {
  ask: (body: { project_id: string; question: string; date_from?: string; date_to?: string }) =>
    api<AskResponse>("/ai/ask", { method: "POST", body }),
  insights: (projectId: string, from: string, to: string) =>
    api<InsightsResponse>("/ai/insights", { query: { project_id: projectId, date_from: from, date_to: to } }),
};
