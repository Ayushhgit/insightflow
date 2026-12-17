/**
 * The AI analyst's fixed instructions and tool list. The Worker sends these to the model; the dashboard engine runs
 * the tools locally over the project's session records. The model never sees raw data or writes queries: it can only
 * call these whitelisted functions, already scoped to the user's project, date range and filters.
 */

export const AI_MODEL = "claude-opus-5-5";
export const AI_MAX_ROUNDS = 8;
export const AI_MAX_RESULT_CHARS = 12_000;

export const AI_SYSTEM = `You are InsightFlow's website and app analytics analyst. You answer questions about the analytics \
data of ONE website or app, using only the tools provided. Every tool is already scoped to the user's project, date range and filters.

Rules:
- Never state a number you did not get from a tool result in this conversation. If data is missing or zero, say so.
- Call tools to gather evidence before answering; prefer 2-5 targeted calls. Compare against the previous period \
(get_overview includes it) when the question is about change.
- Separate what the data shows (facts) from possible explanations (hypotheses). Hypotheses must be phrased as \
possibilities to verify, with the evidence that suggests them.
- When frustration, errors or specific behaviour is relevant, call find_sessions so the user gets replay links.
- If the question needs something no tool provides, say what is missing.
- Finish by calling final_answer exactly once. answer_markdown: concise (under ~250 words), lead with the direct answer, \
use short bullet lists, include concrete metric values. facts: the key numbers you relied on.`;

export const DIMENSIONS = [
  "channel",
  "device_type",
  "browser",
  "os",
  "os_version",
  "model",
  "country",
  "city",
  "network",
  "language",
  "referrer_domain",
  "landing_page",
  "exit_page",
  "utm_campaign",
] as const;

type Schema = Record<string, unknown>;
const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

export interface AiToolDef {
  name: string;
  description: string;
  input_schema: Schema;
  strict?: boolean;
}

export const AI_TOOLS: AiToolDef[] = [
  {
    name: "get_overview",
    description:
      "Key metrics (visitors, sessions, pageviews, engagement, bounce rate, returning %, conversion rate) for the selected range WITH previous-period values and % change, plus top sources, devices and pages. Use first for 'what changed' / 'why did X drop' questions.",
    input_schema: obj({}),
  },
  {
    name: "get_timeseries",
    description: "Visitors/sessions/pageviews per hour or day across the range, to locate when a change happened.",
    input_schema: obj({}),
  },
  {
    name: "get_traffic_breakdown",
    description: "Visitors/sessions (and bounce/conversion for channels) broken down by a dimension.",
    input_schema: obj({ dimension: { type: "string", enum: [...DIMENSIONS] } }, ["dimension"]),
  },
  {
    name: "get_conversion_by_dimension",
    description:
      "Session conversion rate split by channel, device, browser, country or landing page (uses the project's configured conversion events).",
    input_schema: obj({ dimension: { type: "string", enum: ["channel", "device_type", "browser", "country", "landing_page"] } }, ["dimension"]),
  },
  {
    name: "get_pages",
    description:
      "Per-page pageviews, visitors, avg engagement, avg scroll depth, entries and exits. sort_by=exit_rate finds high-abandonment pages.",
    input_schema: obj({ sort_by: { type: "string", enum: ["pageviews", "exit_rate", "engagement"] } }),
  },
  {
    name: "get_frustration_signals",
    description: "Rage clicks, dead clicks, JS errors, quick-backs, worst elements and form abandonment.",
    input_schema: obj({}),
  },
  {
    name: "find_sessions",
    description: "Find concrete sessions (for replay links) matching frustration/error/device/page criteria.",
    input_schema: obj({
      has_rage: { type: "boolean" },
      has_errors: { type: "boolean" },
      has_dead: { type: "boolean" },
      has_replay: { type: "boolean" },
      device_type: { type: "string", enum: ["desktop", "tablet", "mobile"] },
      visited_path: { type: "string" },
      limit: { type: "integer" },
      sort: { type: "string", enum: ["start", "duration", "clicks", "errors"] },
    }),
  },
  {
    name: "get_click_targets",
    description: "Most clicked elements (with rage/dead counts), optionally for one page path.",
    input_schema: obj({ path: { type: "string" } }),
  },
  {
    name: "run_funnel",
    description:
      "Compute an ordered conversion funnel. Steps are events (use '$pageview' with a path for page steps). Returns counts, conversion and drop-off per step, and previous-period counts.",
    input_schema: obj(
      {
        steps: { type: "array", items: obj({ event: { type: "string" }, path: { type: "string" } }, ["event"]) },
        window_days: { type: "integer" },
        breakdown: { type: "string", enum: ["device_type", "browser", "channel", "country"] },
      },
      ["steps"],
    ),
  },
  {
    name: "get_retention",
    description: "Cohort retention (visitor or identified-user) with D1/D7/D30 summary.",
    input_schema: obj({
      interval: { type: "string", enum: ["day", "week", "month"] },
      identity: { type: "string", enum: ["visitor", "user"] },
    }),
  },
  {
    name: "get_performance",
    description:
      "Websites: Core Web Vitals p75 with good/poor shares, slowest pages, by device, top JS errors and failed resources. Apps: crash-free sessions, crashes and start time, overall, by app version and by phone model, and top errors.",
    input_schema: obj({}),
  },
  {
    name: "list_events",
    description: "All tracked event names with counts and unique visitors (find custom/conversion event names).",
    input_schema: obj({}),
  },
  {
    name: "get_user_journeys",
    description: "Most common navigation paths, entry and exit pages; with `page`, the previous and next pages around it.",
    input_schema: obj({ page: { type: "string" } }),
  },
  {
    name: "final_answer",
    description: "Submit the final, evidence-backed answer. Call exactly once, after gathering evidence.",
    strict: true,
    input_schema: obj(
      {
        answer_markdown: { type: "string" },
        facts: { type: "array", items: obj({ label: { type: "string" }, value: { type: "string" } }, ["label", "value"]) },
        hypotheses: { type: "array", items: { type: "string" } },
        session_ids: { type: "array", items: { type: "string" } },
      },
      ["answer_markdown", "facts", "hypotheses", "session_ids"],
    ),
  },
];
