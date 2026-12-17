import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { analyticsApi } from "@/api/endpoints";
import type { DetailKey, FilterKey } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { languageLabel } from "@/lib/device";
import { channelLabel, countryName, fmtDuration, fmtInt, fmtPct, orUnknown, titleCase } from "@/lib/format";
import type { Terms } from "@/lib/terms";

type Tab = "channels" | "referrers" | "campaigns" | "pages" | "geo" | "devices" | "landing";

/** The order follows what people ask first: where a website's visitors come from, which version and phone an app runs on. */
const tabsFor = (t: Terms): { value: Tab; label: string }[] =>
  t.kind === "app"
    ? [
        { value: "devices", label: "Versions & devices" },
        { value: "geo", label: "Locations" },
        { value: "pages", label: "Screens" },
        { value: "channels", label: "Sources" },
        { value: "campaigns", label: "Campaigns" },
        { value: "landing", label: "First & last screens" },
      ]
    : [
        { value: "channels", label: "Sources" },
        { value: "referrers", label: "Referring sites" },
        { value: "campaigns", label: "Campaigns" },
        { value: "pages", label: "Pages" },
        { value: "geo", label: "Locations" },
        { value: "devices", label: "Devices" },
        { value: "landing", label: "Entry & exit pages" },
      ];

const strong = (v: ReactNode) => <span className="font-medium">{v}</span>;

const CHANNEL_HINT: Record<string, string> = {
  direct: "Typed the address or used a bookmark",
  organic_search: "Unpaid results from search engines",
  social: "Links on social networks",
  referral: "Links on other websites",
  paid: "Ads and paid campaigns",
  email: "Links in emails and newsletters",
};
const APP_CHANNEL_HINT: Record<string, string> = {
  direct: "Opened from the home screen",
  organic_search: "Links in search results",
  social: "Links in social apps",
  referral: "Links in other apps and on websites",
  paid: "Ads and paid campaigns",
  email: "Links in emails and newsletters",
  app_store: "Opened right after installing",
};

export default function TrafficPage() {
  const { addFilter } = useWorkspace();
  const t = useTerms();
  const isApp = t.kind === "app";
  const tabs = tabsFor(t);
  const [params, setParams] = useSearchParams();
  const tab = tabs.find((x) => x.value === params.get("tab"))?.value ?? tabs[0].value;
  const q = useScopedQuery("traffic", analyticsApi.traffic);
  const pagesQ = useScopedQuery("pages", analyticsApi.pages, [], { enabled: tab === "pages" });
  const d = q.data;
  const common = { loading: q.isPending, error: q.error, onRetry: () => q.refetch() };
  const filterBy = (key: FilterKey, value: string | null | undefined) => {
    if (value) addFilter({ key, op: "eq", value });
  };

  /** A breakdown with one value per row and the number of people behind it. */
  const values = (
    title: string,
    header: string,
    key: FilterKey,
    rows: { value: string; visitors: number }[] | undefined,
    label: (v: string) => ReactNode = (v) => orUnknown(v),
    empty?: string,
  ) => (
    <DataTable
      title={title}
      exportName={title.toLowerCase().replace(/\W+/g, "-")}
      rows={rows}
      {...common}
      rowKey={(r, i) => `${r.value}-${i}`}
      initialSort={{ key: "visitors", dir: "desc" }}
      pageSize={10}
      onRowClick={(r) => filterBy(key, r.value)}
      emptyTitle={empty ?? "Nothing recorded in this period"}
      columns={[
        { key: "value", header, cell: (r) => label(r.value) },
        { key: "visitors", header: t.Visitors, align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
      ]}
    />
  );
  const detail = (title: string, header: string, key: DetailKey, label?: (v: string) => ReactNode, empty?: string) =>
    values(title, header, key, d?.details[key], label, empty);
  const as = <K extends string>(rows: ({ [P in K]: string } & { visitors: number })[] | undefined, k: K) =>
    rows?.map((r) => ({ value: r[k], visitors: r.visitors }));
  const osName = (v: string) => (v === "Mac OS X" ? "macOS" : orUnknown(v));

  return (
    <div>
      <PageHeader
        title={isApp ? "Audience" : "Traffic"}
        description={
          isApp
            ? "Who uses your app: on which version and phone, where they are and how they got there. Select any row to filter every report by it."
            : "Where visitors come from and where they land. Select any row to filter every report by it."
        }
      />
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setParams((p) => {
            const n = new URLSearchParams(p);
            n.set("tab", v);
            return n;
          })
        }
      >
        <TabsList>
          {tabs.map((x) => (
            <TabsTrigger key={x.value} value={x.value}>
              {x.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="channels">
          <DataTable
            title="Traffic sources"
            description={isApp ? "What led people to open the app" : "How visitors found your site"}
            exportName="channels"
            rows={d?.channels}
            {...common}
            rowKey={(r) => r.channel}
            initialSort={{ key: "visitors", dir: "desc" }}
            onRowClick={(r) => filterBy("channel", r.channel)}
            columns={[
              {
                key: "channel",
                header: "Source",
                value: (r) => r.channel,
                cell: (r) => {
                  const hint = (isApp ? APP_CHANNEL_HINT : CHANNEL_HINT)[r.channel];
                  return (
                    <div>
                      <div className="font-medium">{channelLabel(r.channel)}</div>
                      {hint && <div className="text-[12.5px] text-muted-foreground">{hint}</div>}
                    </div>
                  );
                },
              },
              { key: "visitors", header: t.Visitors, align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
              ...(isApp
                ? []
                : [
                    {
                      key: "bounce_rate",
                      header: "Bounce rate",
                      align: "right" as const,
                      cell: (r: { bounce_rate: number | null }) => fmtPct(r.bounce_rate),
                    },
                  ]),
              { key: "conversion_rate", header: "Conversion", align: "right", cell: (r) => fmtPct(r.conversion_rate, 1) },
            ]}
          />
          {isApp && (
            <DataTable
              className="mt-4"
              title="Apps and sites that led here"
              exportName="referrers"
              rows={d?.referrers}
              {...common}
              rowKey={(r, i) => `${r.referrer_domain}-${i}`}
              initialSort={{ key: "visitors", dir: "desc" }}
              onRowClick={(r) => filterBy("referrer_domain", r.referrer_domain)}
              emptyTitle="No links from other apps or sites in this period"
              columns={[
                { key: "referrer_domain", header: "App or site", cell: (r) => strong(orUnknown(r.referrer_domain)) },
                { key: "visitors", header: t.Visitors, align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
                { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
              ]}
            />
          )}
        </TabsContent>

        <TabsContent value="referrers">
          <DataTable
            title="Referring sites"
            description="Other websites that linked visitors to you"
            exportName="referrers"
            rows={d?.referrers}
            {...common}
            rowKey={(r, i) => `${r.referrer_domain}-${i}`}
            initialSort={{ key: "visitors", dir: "desc" }}
            pageSize={25}
            onRowClick={(r) => filterBy("referrer_domain", r.referrer_domain)}
            columns={[
              { key: "referrer_domain", header: "Site", cell: (r) => strong(orUnknown(r.referrer_domain)) },
              { key: "visitors", header: t.Visitors, align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
            ]}
          />
        </TabsContent>

        <TabsContent value="campaigns">
          <DataTable
            title="Campaigns"
            description={`${t.Visits} from links tagged with utm_source, utm_medium and utm_campaign`}
            exportName="utm"
            rows={d?.utm}
            {...common}
            rowKey={(r, i) => `${r.utm_source}-${r.utm_medium}-${r.utm_campaign}-${i}`}
            initialSort={{ key: "visitors", dir: "desc" }}
            pageSize={25}
            onRowClick={(r) => filterBy("utm_campaign", r.utm_campaign)}
            emptyTitle="No campaign traffic in this period"
            emptyDescription="Add utm_source, utm_medium and utm_campaign to the links you share to see them here."
            columns={[
              { key: "utm_source", header: "Source", cell: (r) => strong(orUnknown(r.utm_source)) },
              { key: "utm_medium", header: "Medium", cell: (r) => strong(orUnknown(r.utm_medium)) },
              { key: "utm_campaign", header: "Campaign", cell: (r) => strong(orUnknown(r.utm_campaign)) },
              { key: "visitors", header: t.Visitors, align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
            ]}
          />
        </TabsContent>

        <TabsContent value="pages">
          <DataTable
            title={t.Pages}
            description={
              isApp ? "How often each screen is seen, and for how long" : "How each page performs: views, time spent and how far people scroll"
            }
            exportName={t.pages}
            rows={pagesQ.data?.pages}
            loading={pagesQ.isPending}
            error={pagesQ.error}
            onRetry={() => pagesQ.refetch()}
            rowKey={(r) => r.path}
            initialSort={{ key: "pageviews", dir: "desc" }}
            pageSize={25}
            onRowClick={(r) => filterBy("path", r.path)}
            columns={[
              { key: "path", header: t.Page, cell: (r) => strong(t.pageName(r.path)) },
              { key: "pageviews", header: t.Views, align: "right", bar: true, cell: (r) => fmtInt(r.pageviews) },
              { key: "visitors", header: t.Visitors, align: "right", cell: (r) => fmtInt(r.visitors) },
              { key: "avg_engagement_s", header: "Avg. time", align: "right", cell: (r) => fmtDuration(r.avg_engagement_s) },
              ...(isApp
                ? []
                : [
                    {
                      key: "avg_scroll_pct",
                      header: "Avg. scroll",
                      align: "right" as const,
                      cell: (r: { avg_scroll_pct: number | null }) => fmtPct(r.avg_scroll_pct, 0),
                    },
                  ]),
              { key: "entries", header: isApp ? "Started here" : "Entered here", align: "right", cell: (r) => fmtInt(r.entries) },
              { key: "exits", header: "Left here", align: "right", cell: (r) => fmtInt(r.exits) },
            ]}
          />
        </TabsContent>

        <TabsContent value="geo">
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            {values("Countries", "Country", "country", as(d?.countries, "country"), (v) => countryName(v))}
            {detail("Cities", "City", "city", undefined, "No cities recorded in this period")}
            {detail("Networks", "Internet or mobile provider", "network", undefined, "No networks recorded in this period")}
            {detail("Languages", "Language", "language", languageLabel, "No languages recorded in this period")}
          </div>
        </TabsContent>

        <TabsContent value="devices">
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            {isApp
              ? values("App versions", "Version", "browser", as(d?.browsers, "browser"))
              : values("Browsers", "Browser", "browser", as(d?.browsers, "browser"))}
            {values(isApp ? "Platforms" : "Operating systems", "System", "os", as(d?.os, "os"), osName)}
            {detail("System versions", "Version", "os_version", undefined, "No system versions recorded in this period")}
            {detail(
              "Device models",
              "Model",
              "model",
              undefined,
              isApp ? "No models recorded in this period" : "Only some browsers tell the phone's model",
            )}
            {values("Device types", "Device", "device_type", as(d?.devices, "device_type"), (v) => (
              <span className="inline-flex items-center gap-2">
                <DeviceIcon type={v} className="size-4 text-muted-foreground" />
                {titleCase(orUnknown(v))}
              </span>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="landing">
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <DataTable
              title={isApp ? "First screens" : "Entry pages"}
              description={`The first ${t.page} of each ${t.visit}`}
              exportName={isApp ? "first-screens" : "landing-pages"}
              rows={d?.landing_pages}
              {...common}
              rowKey={(r) => r.path}
              initialSort={{ key: "sessions", dir: "desc" }}
              onRowClick={(r) => filterBy("path", r.path)}
              columns={[
                { key: "path", header: t.Page, cell: (r) => strong(t.pageName(r.path)) },
                { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
                ...(isApp
                  ? []
                  : [
                      {
                        key: "bounce_rate",
                        header: "Bounce rate",
                        align: "right" as const,
                        cell: (r: { bounce_rate: number | null }) => fmtPct(r.bounce_rate),
                      },
                    ]),
              ]}
            />
            <DataTable
              title={isApp ? "Last screens" : "Exit pages"}
              description={`The last ${t.page} people saw before leaving`}
              exportName={isApp ? "last-screens" : "exit-pages"}
              rows={d?.exit_pages}
              {...common}
              rowKey={(r) => r.path}
              initialSort={{ key: "exits", dir: "desc" }}
              onRowClick={(r) => filterBy("path", r.path)}
              columns={[
                { key: "path", header: t.Page, cell: (r) => strong(t.pageName(r.path)) },
                { key: "exits", header: "Exits", align: "right", bar: true, cell: (r) => fmtInt(r.exits) },
                { key: "exit_rate", header: "Exit rate", align: "right", cell: (r) => fmtPct(r.exit_rate) },
              ]}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
