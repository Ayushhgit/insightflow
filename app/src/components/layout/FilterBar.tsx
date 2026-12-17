import { useState } from "react";
import { ListFilter, X } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { useWorkspace } from "@/hooks/useWorkspace";
import { FILTER_KEYS, type FilterKey, type FilterOp } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SimpleSelect } from "@/components/ui/select";
import { languageLabel } from "@/lib/device";
import { channelLabel, countryName, titleCase } from "@/lib/format";
import type { Terms } from "@/lib/terms";

export const OP_LABEL: Record<FilterOp, string> = { eq: "is", neq: "is not", contains: "contains" };

const FILTER_LABEL: Record<FilterKey, string> = {
  path: "Page",
  channel: "Traffic source",
  device_type: "Device",
  country: "Country",
  browser: "Browser",
  os: "Operating system",
  referrer_domain: "Referring site",
  utm_source: "Campaign source",
  utm_medium: "Campaign medium",
  utm_campaign: "Campaign name",
  city: "City",
  network: "Network",
  model: "Device model",
  os_version: "System version",
  language: "Language",
};

/** In an app, the browser dimension holds the app's version. */
export const filterLabel = (key: FilterKey, t: Terms): string =>
  key === "path" ? t.Page : key === "browser" && t.kind === "app" ? "App version" : (FILTER_LABEL[key] ?? titleCase(key));

/** Order shown in the picker: most useful first. */
const PICKER_ORDER: FilterKey[] = [
  "path",
  "channel",
  "device_type",
  "country",
  "city",
  "browser",
  "os",
  "os_version",
  "model",
  "language",
  "network",
  "referrer_domain",
  "utm_source",
  "utm_medium",
  "utm_campaign",
];

const VALUE_HINTS: Partial<Record<FilterKey, { value: string; label: string }[]>> = {
  device_type: ["desktop", "tablet", "mobile"].map((v) => ({ value: v, label: titleCase(v) })),
  channel: ["direct", "organic_search", "social", "referral", "paid", "email"].map((v) => ({ value: v, label: channelLabel(v) })),
};

const APP_PLACEHOLDER: Partial<Record<FilterKey, string>> = { path: "Checkout", browser: "2.4.1", os: "Android" };
const PLACEHOLDER: Partial<Record<FilterKey, string>> = {
  path: "/pricing",
  country: "Two-letter code, e.g. US",
  browser: "Chrome",
  os: "Windows",
  referrer_domain: "google.com",
  utm_source: "newsletter",
  utm_medium: "email",
  utm_campaign: "winter-sale",
  city: "Bengaluru",
  network: "Jio",
  model: "Pixel 8",
  os_version: "Android 15",
  language: "en-IN",
};

export function filterValueLabel(key: FilterKey, value: string, t: Terms) {
  if (key === "path") return t.pageName(value);
  if (key === "language") return languageLabel(value);
  if (key === "channel") return channelLabel(value);
  if (key === "device_type") return titleCase(value);
  if (key === "country") return countryName(value);
  return value;
}

/** Values seen in this period, so nobody has to remember how a version or a campaign is spelled: [value, meaning]. */
function useSeenValues(key: FilterKey, enabled: boolean): [string, string?][] {
  const d = useScopedQuery("traffic", analyticsApi.traffic, [], { enabled: enabled && key !== "path" }).data;
  switch (key) {
    case "browser":
      return (d?.browsers ?? []).map((r) => [r.browser]);
    case "os":
      return (d?.os ?? []).map((r) => [r.os]);
    case "country":
      return (d?.countries ?? []).map((r) => [r.country, countryName(r.country)]);
    case "referrer_domain":
      return (d?.referrers ?? []).map((r) => [r.referrer_domain]);
    case "utm_source":
    case "utm_medium":
    case "utm_campaign":
      return [...new Set((d?.utm ?? []).map((r) => r[key]))].map((v) => [v]);
    case "city":
    case "network":
    case "model":
    case "os_version":
      return (d?.details[key] ?? []).map((r) => [r.value]);
    case "language":
      return (d?.details.language ?? []).map((r) => [r.value, languageLabel(r.value)]);
    default:
      return [];
  }
}

/** "Filter" button with the add-filter form. */
export function FilterButton() {
  const { addFilter, filters } = useWorkspace();
  const t = useTerms();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<FilterKey>("path");
  const [op, setOp] = useState<FilterOp>("eq");
  const [value, setValue] = useState("");
  const hints = VALUE_HINTS[key];
  const paths = (useScopedQuery("pages", analyticsApi.pages, [], { enabled: open }).data?.pages ?? []).map((p) => p.path);
  const values = useSeenValues(key, open);
  const seen = (key === "path" ? paths.map((p): [string, string?] => [t.pageName(p)]) : values).filter(([v]) => v);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Add filter">
          <ListFilter className="text-muted-foreground" />
          Filter
          {filters.length > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-[11px] leading-[18px] text-primary-foreground tabular">{filters.length}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-4">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const v = value.trim();
            if (!v) return;
            addFilter({ key, op, value: key === "path" && op !== "contains" ? t.pagePath(v, paths) : v });
            setValue("");
            setOpen(false);
          }}
        >
          <p className="text-[13px] text-muted-foreground">Show only {t.visits} that match. Applies to every report that supports filters.</p>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div className="space-y-1.5">
              <Label>Show {t.visits} where</Label>
              <SimpleSelect
                ariaLabel="Filter property"
                value={key}
                onValueChange={(k) => {
                  setKey(k);
                  setValue("");
                }}
                options={PICKER_ORDER.filter((k) => (FILTER_KEYS as readonly string[]).includes(k)).map((k) => ({
                  value: k,
                  label: filterLabel(k, t),
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="invisible">Match</Label>
              <SimpleSelect
                ariaLabel="Filter operator"
                className="w-28"
                value={op}
                onValueChange={setOp}
                options={(["eq", "neq", "contains"] as FilterOp[]).map((o) => ({ value: o, label: OP_LABEL[o] }))}
              />
            </div>
          </div>
          {hints && op !== "contains" ? (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Value">
              {hints.map((h) => (
                <button
                  key={h.value}
                  type="button"
                  role="radio"
                  aria-checked={value === h.value}
                  onClick={() => setValue(h.value)}
                  className={
                    "cursor-pointer rounded-md border px-2.5 py-1 text-[13px] transition-colors " +
                    (value === h.value ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted")
                  }
                >
                  {h.label}
                </button>
              ))}
            </div>
          ) : (
            <>
              <Input
                id="filter-value"
                aria-label="Value"
                list="filter-values"
                autoComplete="off"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={(t.kind === "app" ? APP_PLACEHOLDER[key] : undefined) ?? PLACEHOLDER[key] ?? "Value"}
                autoFocus
              />
              <datalist id="filter-values">
                {seen.slice(0, 100).map(([v, meaning]) => (
                  <option key={v} value={v}>
                    {meaning}
                  </option>
                ))}
              </datalist>
            </>
          )}
          <Button type="submit" className="w-full" disabled={!value.trim()}>
            Apply filter
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Active filters as removable chips; renders nothing when there are none. */
export function FilterChips() {
  const { filters, removeFilter, setFilters } = useWorkspace();
  const t = useTerms();
  if (!filters.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
      {filters.map((f, i) => (
        <span
          key={`${f.key}-${f.op}-${f.value}-${i}`}
          className="inline-flex h-7 items-center gap-1 rounded-md bg-accent pl-2.5 pr-1 text-[13px] text-accent-foreground"
        >
          <span>{filterLabel(f.key, t)}</span>
          <span className="opacity-70">{OP_LABEL[f.op]}</span>
          <span className="max-w-48 truncate font-semibold">{filterValueLabel(f.key, f.value, t)}</span>
          <button
            type="button"
            onClick={() => removeFilter(i)}
            className="ml-0.5 cursor-pointer rounded p-1 hover:bg-primary/15"
            aria-label={`Remove filter ${filterLabel(f.key, t)} ${OP_LABEL[f.op]} ${f.value}`}
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      <Button variant="ghost" size="sm" className="h-7 px-2 text-muted-foreground" onClick={() => setFilters([])}>
        Clear filters
      </Button>
    </div>
  );
}
