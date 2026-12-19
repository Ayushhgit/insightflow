import type { AppInfo, ProjectKind, VisitorDevice, VisitorGeo } from "../../shared/model";
// Types mirror docs/api-reference.md (InsightFlow API v1). Fields that the
// contract does not guarantee are marked optional so the UI degrades gracefully.

export type { ProjectKind };
export type Role = "owner" | "admin" | "member" | "viewer";
export type Timestamp = string | number;

export interface User {
  id: string;
  email: string;
  name: string;
  created_at: string;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
  user: User;
}

export interface MeResponse {
  user: User;
  organizations: { id: string; name: string; role: Role }[];
}

export interface OrganizationSummary {
  id: string;
  name: string;
  role: Role;
  created_at: string;
}

export interface Subscription {
  plan: "free" | "pro" | "business";
  status: string;
  monthly_event_quota: number | null;
  events_this_month: number | null;
  billing_provider: null | "stripe";
  current_period_end: string | null;
}

export interface OrgMember {
  user_id: string;
  email: string;
  name: string;
  role: Role;
}

export interface OrgInvitation {
  id: string;
  email: string;
  role: Role;
  created_at: string;
}

export interface OrganizationDetail extends OrganizationSummary {
  members: OrgMember[];
  invitations: OrgInvitation[];
  subscription: Subscription | null;
}

export interface ProjectSettings {
  replay_enabled: boolean;
  replay_sample_rate: number;
  sample_rate: number;
  capture_clicks: boolean;
  capture_scroll: boolean;
  capture_mousemove: boolean;
  capture_errors: boolean;
  capture_performance: boolean;
  mask_all_inputs: boolean;
  mask_all_text: boolean;
  mask_selectors: string[];
  block_selectors: string[];
  allowed_domains: string[];
  conversion_events: string[];
  retention_days: number;
  respect_dnt: boolean;
  require_consent: boolean;
  store_ip: boolean;
}

export interface Project {
  id: string;
  organization_id: string;
  name: string;
  kind: ProjectKind;
  /** The website's domain, or an app's bundle id (may be empty). */
  domain: string;
  public_key: string;
  created_at: string;
  settings: ProjectSettings;
  snippet: string;
  npm_snippet: string;
}

export interface InstallStatus {
  installed: boolean;
  events_received: number;
  last_event_at: string | null;
  last_url: string | null;
}

// ---------- Saved objects ----------
export interface EventDefinition {
  id: string;
  name: string;
  display_name?: string | null;
  description?: string | null;
  is_conversion: boolean;
  created_at?: string;
}

export interface FunnelStep {
  event: string;
  path?: string;
  label?: string;
}

export interface SavedFunnel {
  id: string;
  name: string;
  steps: FunnelStep[];
  window_days: number;
  created_at?: string;
  updated_at?: string;
}

export type WidgetType = "metric" | "timeseries" | "breakdown" | "funnel" | "retention" | "events";
export type MetricKey = "visitors" | "sessions" | "pageviews" | "bounce_rate" | "avg_engagement_s" | "conversion_rate" | "crash_free_pct";
export type BreakdownDimension = "channel" | "device_type" | "browser" | "os" | "country" | "path" | DetailKey;

export interface Widget {
  id: string;
  type: WidgetType;
  title: string;
  config: Record<string, unknown>;
}

export interface Dashboard {
  id: string;
  name: string;
  widgets: Widget[];
  created_at?: string;
  updated_at?: string;
}

// ---------- Filters ----------
export const FILTER_KEYS = [
  "device_type",
  "browser",
  "os",
  "country",
  "channel",
  "path",
  "referrer_domain",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "city",
  "network",
  "model",
  "os_version",
  "language",
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type FilterOp = "eq" | "neq" | "contains";
export interface Filter {
  key: FilterKey;
  op: FilterOp;
  value: string;
}

// ---------- Analytics ----------
export interface MetricValue {
  value: number | null;
  previous: number | null;
  change_pct: number | null;
}

export interface OverviewResponse {
  range: { from: string; to: string; prev_from?: string; prev_to?: string };
  interval: "hour" | "day";
  metrics: {
    visitors: MetricValue;
    sessions: MetricValue;
    pageviews: MetricValue;
    avg_engagement_s: MetricValue;
    pages_per_session: MetricValue;
    bounce_rate: MetricValue;
    returning_pct: MetricValue;
    conversion_rate: MetricValue;
    /** Share of sessions without a crash. Apps only. */
    crash_free_pct: MetricValue;
  };
  timeseries: { date: string; visitors: number; sessions: number; pageviews: number }[];
  /** Same buckets for the previous period of equal length (aligned by position), empty when not computed. */
  previous_timeseries?: { date: string; visitors: number; sessions: number; pageviews: number }[];
  sources: { channel: string; visitors: number; sessions: number }[];
  devices: { device_type: string; visitors: number }[];
  /** App versions, and the systems they run on. Empty for websites. */
  versions: { version: string; visitors: number }[];
  platforms: { os: string; visitors: number }[];
  top_pages: { path: string; pageviews: number; visitors: number }[];
}

/** Breakdowns that list values with their number of visitors; each is also a filter. */
export type DetailKey = "city" | "network" | "model" | "os_version" | "language";

export interface TrafficResponse {
  channels: { channel: string; visitors: number; sessions: number; bounce_rate: number | null; conversion_rate: number | null }[];
  referrers: { referrer_domain: string; visitors: number; sessions: number }[];
  utm: { utm_source: string; utm_medium: string; utm_campaign: string; visitors: number; sessions: number }[];
  countries: { country: string; visitors: number }[];
  devices: { device_type: string; visitors: number }[];
  browsers: { browser: string; visitors: number }[];
  os: { os: string; visitors: number }[];
  details: Record<DetailKey, { value: string; visitors: number }[]>;
  landing_pages: { path: string; sessions: number; bounce_rate: number | null }[];
  exit_pages: { path: string; exits: number; exit_rate: number | null }[];
}

export interface PageRow {
  path: string;
  pageviews: number;
  visitors: number;
  avg_engagement_s: number | null;
  avg_scroll_pct: number | null;
  entries: number;
  exits: number;
}
export interface PagesResponse {
  pages: PageRow[];
}

export interface ElementRow {
  selector: string;
  text: string | null;
  path: string;
  count: number;
}

export interface EngagementResponse {
  avg_engagement_s: number | null;
  avg_session_duration_s: number | null;
  median_session_duration_s: number | null;
  avg_scroll_pct: number | null;
  interactions_per_session: number | null;
  frustration: {
    rage_clicks: number;
    dead_clicks: number;
    errors: number;
    quickbacks: number;
    sessions_with_rage: number;
    sessions_with_errors: number;
    total_sessions: number;
  };
  timeseries: { date: string; avg_engagement_s: number | null; avg_session_duration_s: number | null }[];
  scroll_distribution: { bucket: number; pageviews: number }[];
  duration_distribution: { bucket: string; sessions: number }[];
  top_rage_elements: ElementRow[];
  top_dead_elements: ElementRow[];
  forms: { form: string; path: string; starts: number; submits: number; abandons: number; completion_rate: number | null }[];
}

export interface EventListRow {
  event: string;
  count: number;
  visitors: number;
  last_seen: Timestamp | null;
  is_custom: boolean;
}
export interface EventListResponse {
  events: EventListRow[];
}
export interface EventDetailResponse {
  event: string;
  total: number;
  visitors: number;
  timeseries: { date: string; count: number; visitors: number }[];
  properties: { key: string; values: { value: unknown; count: number }[] }[];
  recent: { timestamp: Timestamp; visitor_id: string; session_id: string; path: string | null; props: Record<string, unknown> | null }[];
}

export interface Session {
  session_id: string;
  visitor_id: string;
  user_id: string | null;
  start: Timestamp;
  end: Timestamp;
  duration_s: number;
  engaged_s: number | null;
  pageviews: number;
  events: number;
  clicks: number;
  rage_clicks: number;
  dead_clicks: number;
  errors: number;
  entry_url: string | null;
  exit_url: string | null;
  entry_path: string | null;
  exit_path: string | null;
  country: string | null;
  device_type: string | null;
  browser: string | null;
  os: string | null;
  channel: string | null;
  referrer_domain: string | null;
  has_replay: boolean;
  is_new: boolean;
  /** City, region and the rest of the IP lookup; null on sessions recorded before these were collected. */
  city: string | null;
  geo: VisitorGeo | null;
  device: VisitorDevice | null;
  /** The app a visit happened in; null on a website. */
  app: AppInfo | null;
  /** Apps: time from launch to the first screen, and how often the app crashed. */
  start_ms: number | null;
  crashes: number;
}
export interface SessionsResponse {
  items: Session[];
  total: number;
  page: number;
  page_size: number;
}
export interface SessionEvent {
  uuid: string;
  timestamp: Timestamp;
  event: string;
  path: string | null;
  url: string | null;
  props: Record<string, unknown> | null;
}
export interface SessionDetailResponse {
  session: Session;
  events: SessionEvent[];
}

/** Replay event as stored by the API (InsightFlow replay format — see sdk/src/replay/types.ts). */
export interface ReplayEventJson {
  type: number;
  data: unknown;
  timestamp: number;
}
export interface ReplayResponse {
  session_id: string;
  events: ReplayEventJson[];
  chunks: number;
  start: Timestamp | null;
  end: Timestamp | null;
}

export interface FunnelResult {
  total_entered: number;
  steps: {
    index: number;
    label: string;
    count: number;
    conversion_from_start: number | null;
    conversion_from_prev: number | null;
    dropoff: number;
    median_time_from_prev_s: number | null;
  }[];
  breakdown: { value: string; counts: number[]; conversion: number | null }[];
  previous?: { steps: { count: number }[] } | null;
}
export type FunnelBreakdown = "device_type" | "browser" | "channel" | "country";
export type Identity = "visitor" | "user";
export interface FunnelRequest {
  project_id: string;
  steps: FunnelStep[];
  window_days: number;
  date_from?: string;
  date_to?: string;
  breakdown?: FunnelBreakdown;
  identity: Identity;
}

export type RetentionInterval = "day" | "week" | "month";
export interface RetentionResponse {
  interval: RetentionInterval;
  identity: Identity;
  cohorts: { cohort: string; size: number; values: number[] }[];
  summary: { d1: number | null; d7: number | null; d30: number | null };
}

export interface JourneysResponse {
  top_paths: { path: string[]; sessions: number }[];
  entries: { path: string; sessions: number }[];
  exits: { path: string; sessions: number }[];
  sankey: { nodes: { name: string }[]; links: { source: number; target: number; value: number }[] };
  page?: {
    path: string;
    previous: { path: string; count: number }[];
    next: { path: string; count: number }[];
    exit_count: number;
  } | null;
}

export type VitalKey = "lcp" | "inp" | "cls" | "fcp" | "ttfb";
export interface VitalSummary {
  p75: number | null;
  good_pct: number | null;
  needs_pct: number | null;
  poor_pct: number | null;
  samples: number;
}
interface HealthSummary {
  sessions: number;
  visitors: number;
  /** Share of sessions without a crash. */
  crash_free_pct: number | null;
  errors: number;
  /** Time from launch to the first screen, ms: typical (median) and slow (one start in ten takes longer). */
  start_p50: number | null;
  start_p90: number | null;
}
export interface AppHealth extends HealthSummary {
  crashes: number;
  crash_free_users_pct: number | null;
  start_samples: number;
  timeseries: { date: string; crash_free_pct: number | null; start_p50: number | null; start_p90: number | null }[];
  by_version: ({ value: string } & HealthSummary)[];
  by_model: ({ value: string } & HealthSummary)[];
}

export interface PerformanceResponse {
  /** Starts and crashes of an app; null for websites. */
  app: AppHealth | null;
  vitals: Record<VitalKey, VitalSummary>;
  timeseries: ({ date: string } & Partial<Record<VitalKey, number | null>>)[];
  by_page: ({ path: string; samples: number } & Partial<Record<VitalKey, number | null>>)[];
  by_device: { device_type: string; lcp: number | null; inp: number | null; cls: number | null; samples: number }[];
  by_browser: { browser: string; lcp: number | null; inp: number | null; cls: number | null; samples: number }[];
  errors: { message: string; source: string | null; count: number; crashes: number; sessions: number; last_seen: Timestamp | null }[];
  failed_resources: { url: string; resource_type: string | null; count: number }[];
  page_load: { path: string; avg_load_ms: number | null; avg_dom_ready_ms: number | null; avg_ttfb_ms: number | null; samples: number }[];
}

// ---------- Heatmaps ----------
export type DeviceType = "desktop" | "tablet" | "mobile";
export interface HeatmapPage {
  path: string;
  clicks: number;
  pageviews: number;
  has_snapshot: boolean;
  /** Someone scrolled it. Always false in native apps, whose SDKs do not report scrolling. */
  scrolls: boolean;
}
export interface ClickPoint {
  x: number;
  y: number;
  doc_w: number;
  doc_h: number;
  selector: string | null;
  ex: number | null;
  ey: number | null;
  count: number;
}
export interface ClickHeatmap {
  total_clicks: number;
  points: ClickPoint[];
  top_elements: { selector: string; text: string | null; clicks: number; rage_clicks: number; dead_clicks: number; pct: number | null }[];
}
export interface ScrollHeatmap {
  pageviews: number;
  avg_fold_px: number | null;
  avg_doc_height: number | null;
  buckets: { depth_pct: number; reached_pct: number }[];
}
export interface MovementHeatmap {
  total_points: number;
  points: { x: number; y: number; doc_w: number; count: number }[];
}
export interface SnapshotResponse {
  session_id: string;
  timestamp: Timestamp;
  doc_w: number;
  doc_h: number;
  events: ReplayEventJson[];
}

// ---------- AI ----------
export interface AskResponse {
  mode: "llm" | "rules";
  model: string | null;
  answer_markdown: string;
  facts: { label: string; value: string | number | null }[];
  hypotheses: string[];
  evidence: { tool: string; args: unknown; summary: string }[];
  charts: { kind: "bar" | "line"; title: string; x: string; y: string | string[]; data: Record<string, unknown>[] }[];
  sessions: { session_id: string; reason: string }[];
}

export type InsightSeverity = "info" | "warning" | "critical";
export interface Insight {
  id: string;
  kind: string;
  severity: InsightSeverity;
  title: string;
  description: string;
  metric: string | null;
  current: number | null;
  previous: number | null;
  change_pct: number | null;
  link: string | null;
}
export interface InsightsResponse {
  generated_at: Timestamp;
  range: unknown;
  insights: Insight[];
}
