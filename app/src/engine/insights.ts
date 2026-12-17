/**
 * Automatic insights: fixed rules over measured aggregates, current period vs the previous one. Each insight carries
 * the values it is based on; thresholds and minimum sample sizes keep noise out.
 */
import type { Insight, InsightSeverity, InsightsResponse } from "@/api/types";
import { termsFor, type Terms } from "@/lib/terms";
import type { Analysis } from "./analysis";
import { bounced } from "./ctx";
import { iso, pct, round, count } from "./util";

const MIN_SESSIONS = 10;

function ins(
  kind: string,
  severity: InsightSeverity,
  title: string,
  description: string,
  metric: string,
  current: number | null,
  previous: number | null,
  change: number | null,
  link: string,
): Insight {
  return { id: `${kind}:${metric}:${title}`.slice(0, 120), kind, severity, title, description, metric, current, previous, change_pct: change, link };
}

export async function generateInsights(a: Analysis, t: Terms = termsFor("web")): Promise<InsightsResponse> {
  const out: Insight[] = [];
  const [ctx, prev] = await Promise.all([a.ctx(), a.prev()]);
  const ov = await a.overview(true);
  const m = ov.metrics;
  const sessions = m.sessions.value ?? 0;
  const prevSessions = m.sessions.previous ?? 0;

  const ch = m.visitors.change_pct;
  if (ch !== null && Math.abs(ch) >= 20 && Math.max(sessions, prevSessions) >= MIN_SESSIONS) {
    const down = ch < 0;
    const src = [...ov.sources].sort((x, y) => y.sessions - x.sessions)[0];
    out.push(
      ins(
        "traffic_change",
        down ? "warning" : "info",
        `${t.Visitors} ${down ? "dropped" : "grew"} ${Math.abs(ch)}% vs previous period`,
        `${m.visitors.previous} → ${m.visitors.value} unique ${t.visitors}.` + (src ? ` Largest source this period: ${src.channel} (${src.sessions} sessions).` : ""),
        "visitors",
        m.visitors.value,
        m.visitors.previous,
        ch,
        "/traffic",
      ),
    );
  }

  const cr = m.conversion_rate;
  if (cr.value !== null && cr.change_pct !== null && cr.change_pct <= -15 && sessions >= MIN_SESSIONS) {
    out.push(
      ins(
        "conversion_drop",
        cr.change_pct <= -30 ? "critical" : "warning",
        `Conversion rate fell ${Math.abs(cr.change_pct)}%`,
        `Session conversion rate went from ${cr.previous}% to ${cr.value}%. Check the funnel and recent releases.`,
        "conversion_rate",
        cr.value,
        cr.previous,
        cr.change_pct,
        "/funnels",
      ),
    );
  }

  const pageRows = (await a.pages()).pages.filter((p) => p.pageviews >= 15);
  for (const p of [...pageRows].sort((x, y) => y.exits / y.pageviews - x.exits / x.pageviews).slice(0, 2)) {
    const rate = round((100 * p.exits) / p.pageviews, 1);
    if (rate >= 55 && p.path !== "/" && !(t.kind === "app" && p.path === ov.top_pages[0]?.path)) {
      out.push(
        ins(
          "high_abandonment_page",
          "warning",
          `${rate}% of views of ${t.pagePhrase(p.path)} end the session`,
          `${p.exits} exits out of ${count(p.pageviews, t.view)}` + (t.kind === "app" ? "." : `; avg scroll depth ${p.avg_scroll_pct ?? "n/a"}%.`),
          "exit_rate",
          rate,
          null,
          null,
          `/heatmaps?path=${encodeURIComponent(p.path)}`,
        ),
      );
    }
  }

  const eng = await a.engagement();
  const fr = eng.frustration;
  if (fr.total_sessions >= MIN_SESSIONS && fr.sessions_with_rage / fr.total_sessions >= 0.05) {
    const share = round((100 * fr.sessions_with_rage) / fr.total_sessions, 1);
    const top = eng.top_rage_elements[0];
    out.push(
      ins(
        "frustration",
        "warning",
        `${share}% of sessions contain rage ${t.clicks}`,
        `${count(fr.rage_clicks, `rage ${t.click}`)} across ${count(fr.sessions_with_rage, "session")}.` + (top ? ` Most affected: ${top.text ? `“${top.text}”` : top.selector} on ${t.pagePhrase(top.path)}.` : ""),
        "rage_session_pct",
        share,
        null,
        null,
        "/sessions?has_rage=true",
      ),
    );
  }

  const byDevice = new Map<string, { n: number; b: number }>();
  for (const r of ctx.sessions) {
    if (!r.pv.length) continue;
    const d = byDevice.get(r.dv) ?? { n: 0, b: 0 };
    d.n++;
    if (bounced(r, ctx.conv)) d.b++;
    byDevice.set(r.dv, d);
  }
  const mob = byDevice.get("mobile");
  const desk = byDevice.get("desktop");
  if (mob && desk && mob.n >= MIN_SESSIONS && desk.n >= MIN_SESSIONS) {
    const mb = pct(mob.b, mob.n)!;
    const db = pct(desk.b, desk.n)!;
    const gap = round(mb - db, 1);
    if (Math.abs(gap) >= 15) {
      const worse = gap > 0 ? "mobile" : "desktop";
      out.push(
        ins(
          "device_gap",
          "warning",
          `${worse[0].toUpperCase() + worse.slice(1)} bounce rate is ${Math.abs(gap)} pts higher`,
          `Mobile ${mb}% vs desktop ${db}% bounce rate.`,
          "bounce_rate_gap",
          gap,
          null,
          null,
          `/sessions?device_type=${worse}`,
        ),
      );
    }
  }

  const curErr = fr.errors;
  const prevErr = prev.sessions.reduce((s, r) => s + r.n.err, 0);
  if (curErr >= 10 && curErr >= 1.5 * Math.max(prevErr, 1)) {
    out.push(
      ins(
        "error_spike",
        curErr >= 3 * Math.max(prevErr, 1) ? "critical" : "warning",
        `${t.kind === "app" ? "Errors" : "JavaScript errors"} up to ${curErr} (from ${prevErr})`,
        "Investigate the top errors in Performance → Errors.",
        "errors",
        curErr,
        prevErr,
        prevErr ? round((100 * (curErr - prevErr)) / prevErr, 1) : null,
        "/performance",
      ),
    );
  }

  const perf = await a.performance();
  if (perf.app && perf.app.sessions >= MIN_SESSIONS && perf.app.crash_free_pct !== null && perf.app.crash_free_pct < 99) {
    const worst = perf.app.by_version.filter((v) => v.sessions >= 5).sort((x, y) => (x.crash_free_pct ?? 100) - (y.crash_free_pct ?? 100))[0];
    out.push(
      ins(
        "crashes",
        perf.app.crash_free_pct < 97 ? "critical" : "warning",
        `${round(100 - perf.app.crash_free_pct, 1)}% of sessions crash`,
        `${count(perf.app.crashes, "crash", "crashes")} in ${count(perf.app.sessions, "session")}.` + (worst && perf.app.by_version.length > 1 ? ` Version ${worst.value} is the least stable, with ${round(worst.crash_free_pct ?? 0, 1)}% crash-free sessions.` : ""),
        "crash_free_pct",
        perf.app.crash_free_pct,
        null,
        null,
        "/performance",
      ),
    );
  }
  if (perf.app && perf.app.start_samples >= MIN_SESSIONS && (perf.app.start_p90 ?? 0) > 5000) {
    out.push(
      ins(
        "slow_start",
        "warning",
        `One start in ten takes over ${round(perf.app.start_p90! / 1000, 1)} seconds`,
        `The typical start takes ${round((perf.app.start_p50 ?? 0) / 1000, 1)} seconds. People often give up on an app that takes more than 5.`,
        "start_p90",
        perf.app.start_p90,
        null,
        null,
        "/performance",
      ),
    );
  }
  for (const page of perf.by_page.filter((x) => (x.lcp ?? 0) > 4000 && x.samples >= 5).slice(0, 2)) {
    out.push(
      ins(
        "slow_page",
        "warning",
        `${page.path} has poor LCP (${Math.round(page.lcp!)} ms p75)`,
        "Largest Contentful Paint above 4s is rated poor and usually hurts engagement.",
        "lcp_p75",
        page.lcp ?? null,
        null,
        null,
        "/performance",
      ),
    );
  }

  const [d7, d7Prev] = await a.d7Pair();
  if (d7 !== null && d7Prev) {
    const change = round((100 * (d7 - d7Prev)) / d7Prev, 1);
    if (Math.abs(change) >= 20) {
      out.push(
        ins(
          "retention_change",
          change < 0 ? "warning" : "info",
          `Day-7 ${t.visitor} retention ${change < 0 ? "fell" : "rose"} ${Math.abs(change)}%`,
          `D7 retention ${d7Prev}% → ${d7}%.`,
          "d7_retention",
          d7,
          d7Prev,
          change,
          "/retention",
        ),
      );
    }
  }

  const order: Record<InsightSeverity, number> = { critical: 0, warning: 1, info: 2 };
  out.sort((x, y) => order[x.severity] - order[y.severity]);
  return { generated_at: iso(ctx.now)!, range: { from: iso(ctx.start), to: iso(ctx.end) }, insights: out };
}
