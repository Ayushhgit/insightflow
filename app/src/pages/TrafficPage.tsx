import { useSearchParams } from "react-router-dom";
import { analyticsApi } from "@/api/endpoints";
import type { FilterKey } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { channelLabel, countryName, fmtDuration, fmtInt, fmtPct, orUnknown, titleCase } from "@/lib/format";

const TABS = ["channels", "referrers", "campaigns", "pages", "geo", "landing"] as const;
type Tab = (typeof TABS)[number];

const mono = (v: string | null | undefined) => <span className="font-medium">{orUnknown(v)}</span>;

const CHANNEL_HINT: Record<string, string> = {
  direct: "Typed the address or used a bookmark",
  organic_search: "Unpaid results from search engines",
  social: "Links on social networks",
  referral: "Links on other websites",
  paid: "Ads and paid campaigns",
  email: "Links in emails and newsletters",
};

export default function TrafficPage() {
  const { addFilter } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "channels";
  const q = useScopedQuery("traffic", analyticsApi.traffic);
  const pagesQ = useScopedQuery("pages", analyticsApi.pages, [], { enabled: tab === "pages" });
  const d = q.data;
  const common = { loading: q.isPending, error: q.error, onRetry: () => q.refetch() };
  const filterBy = (key: FilterKey, value: string | null | undefined) => {
    if (value) addFilter({ key, op: "eq", value });
  };

  return (
    <div>
      <PageHeader title="Traffic" description="Where visitors come from and where they land. Select any row to filter every report by it." />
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
          <TabsTrigger value="channels">Sources</TabsTrigger>
          <TabsTrigger value="referrers">Referring sites</TabsTrigger>
          <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
          <TabsTrigger value="pages">Pages</TabsTrigger>
          <TabsTrigger value="geo">Locations &amp; devices</TabsTrigger>
          <TabsTrigger value="landing">Entry &amp; exit pages</TabsTrigger>
        </TabsList>

        <TabsContent value="channels">
          <DataTable
            title="Traffic sources"
            description="How visitors found your site"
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
                cell: (r) => (
                  <div>
                    <div className="font-medium">{channelLabel(r.channel)}</div>
                    {CHANNEL_HINT[r.channel] && <div className="text-[12.5px] text-muted-foreground">{CHANNEL_HINT[r.channel]}</div>}
                  </div>
                ),
              },
              { key: "visitors", header: "Visitors", align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
              { key: "bounce_rate", header: "Bounce rate", align: "right", cell: (r) => fmtPct(r.bounce_rate) },
              { key: "conversion_rate", header: "Conversion", align: "right", cell: (r) => fmtPct(r.conversion_rate, 1) },
            ]}
          />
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
              { key: "referrer_domain", header: "Site", cell: (r) => mono(r.referrer_domain) },
              { key: "visitors", header: "Visitors", align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
            ]}
          />
        </TabsContent>

        <TabsContent value="campaigns">
          <DataTable
            title="Campaigns"
            description="Visits from links tagged with utm_source, utm_medium and utm_campaign"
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
              { key: "utm_source", header: "Source", cell: (r) => mono(r.utm_source) },
              { key: "utm_medium", header: "Medium", cell: (r) => mono(r.utm_medium) },
              { key: "utm_campaign", header: "Campaign", cell: (r) => mono(r.utm_campaign) },
              { key: "visitors", header: "Visitors", align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
            ]}
          />
        </TabsContent>

        <TabsContent value="pages">
          <DataTable
            title="Pages"
            description="How each page performs: views, time spent and how far people scroll"
            exportName="pages"
            rows={pagesQ.data?.pages}
            loading={pagesQ.isPending}
            error={pagesQ.error}
            onRetry={() => pagesQ.refetch()}
            rowKey={(r) => r.path}
            initialSort={{ key: "pageviews", dir: "desc" }}
            pageSize={25}
            onRowClick={(r) => filterBy("path", r.path)}
            columns={[
              { key: "path", header: "Page", cell: (r) => mono(r.path) },
              { key: "pageviews", header: "Pageviews", align: "right", bar: true, cell: (r) => fmtInt(r.pageviews) },
              { key: "visitors", header: "Visitors", align: "right", cell: (r) => fmtInt(r.visitors) },
              { key: "avg_engagement_s", header: "Avg. time", align: "right", cell: (r) => fmtDuration(r.avg_engagement_s) },
              { key: "avg_scroll_pct", header: "Avg. scroll", align: "right", cell: (r) => fmtPct(r.avg_scroll_pct, 0) },
              { key: "entries", header: "Entered here", align: "right", cell: (r) => fmtInt(r.entries) },
              { key: "exits", header: "Left here", align: "right", cell: (r) => fmtInt(r.exits) },
            ]}
          />
        </TabsContent>

        <TabsContent value="geo">
          <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <DataTable
              title="Countries"
              exportName="countries"
              rows={d?.countries}
              {...common}
              rowKey={(r, i) => `${r.country}-${i}`}
              initialSort={{ key: "visitors", dir: "desc" }}
              onRowClick={(r) => filterBy("country", r.country)}
              columns={[
                { key: "country", header: "Country", value: (r) => countryName(r.country), cell: (r) => countryName(r.country) },
                { key: "visitors", header: "Visitors", align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              ]}
            />
            <DataTable
              title="Devices"
              exportName="devices"
              rows={d?.devices}
              {...common}
              rowKey={(r, i) => `${r.device_type}-${i}`}
              initialSort={{ key: "visitors", dir: "desc" }}
              onRowClick={(r) => filterBy("device_type", r.device_type)}
              columns={[
                {
                  key: "device_type",
                  header: "Device",
                  cell: (r) => (
                    <span className="inline-flex items-center gap-2">
                      <DeviceIcon type={r.device_type} className="size-4 text-muted-foreground" />
                      {titleCase(orUnknown(r.device_type))}
                    </span>
                  ),
                },
                { key: "visitors", header: "Visitors", align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              ]}
            />
            <DataTable
              title="Browsers"
              exportName="browsers"
              rows={d?.browsers}
              {...common}
              rowKey={(r, i) => `${r.browser}-${i}`}
              initialSort={{ key: "visitors", dir: "desc" }}
              onRowClick={(r) => filterBy("browser", r.browser)}
              columns={[
                { key: "browser", header: "Browser", cell: (r) => orUnknown(r.browser) },
                { key: "visitors", header: "Visitors", align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              ]}
            />
            <DataTable
              title="Operating systems"
              exportName="os"
              rows={d?.os}
              {...common}
              rowKey={(r, i) => `${r.os}-${i}`}
              initialSort={{ key: "visitors", dir: "desc" }}
              onRowClick={(r) => filterBy("os", r.os)}
              columns={[
                { key: "os", header: "System", cell: (r) => orUnknown(r.os) },
                { key: "visitors", header: "Visitors", align: "right", bar: true, cell: (r) => fmtInt(r.visitors) },
              ]}
            />
          </div>
        </TabsContent>

        <TabsContent value="landing">
          <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <DataTable
              title="Entry pages"
              description="The first page of each visit"
              exportName="landing-pages"
              rows={d?.landing_pages}
              {...common}
              rowKey={(r) => r.path}
              initialSort={{ key: "sessions", dir: "desc" }}
              onRowClick={(r) => filterBy("path", r.path)}
              columns={[
                { key: "path", header: "Page", cell: (r) => mono(r.path) },
                { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
                { key: "bounce_rate", header: "Bounce rate", align: "right", cell: (r) => fmtPct(r.bounce_rate) },
              ]}
            />
            <DataTable
              title="Exit pages"
              description="The last page people saw before leaving"
              exportName="exit-pages"
              rows={d?.exit_pages}
              {...common}
              rowKey={(r) => r.path}
              initialSort={{ key: "exits", dir: "desc" }}
              onRowClick={(r) => filterBy("path", r.path)}
              columns={[
                { key: "path", header: "Page", cell: (r) => mono(r.path) },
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
