import { useState } from "react";
import { ListFilter, X } from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { FILTER_KEYS, type FilterKey, type FilterOp } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SimpleSelect } from "@/components/ui/select";
import { channelLabel, countryName, titleCase } from "@/lib/format";

export const OP_LABEL: Record<FilterOp, string> = { eq: "is", neq: "is not", contains: "contains" };

export const FILTER_LABEL: Record<FilterKey, string> = {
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
};

/** Order shown in the picker: most useful first. */
const PICKER_ORDER: FilterKey[] = ["path", "channel", "device_type", "country", "browser", "os", "referrer_domain", "utm_source", "utm_medium", "utm_campaign"];

const VALUE_HINTS: Partial<Record<FilterKey, { value: string; label: string }[]>> = {
  device_type: ["desktop", "tablet", "mobile"].map((v) => ({ value: v, label: titleCase(v) })),
  channel: ["direct", "organic_search", "social", "referral", "paid", "email"].map((v) => ({ value: v, label: channelLabel(v) })),
};

const PLACEHOLDER: Partial<Record<FilterKey, string>> = {
  path: "/pricing",
  country: "Two-letter code, e.g. US",
  browser: "Chrome",
  os: "Windows",
  referrer_domain: "google.com",
  utm_source: "newsletter",
  utm_medium: "email",
  utm_campaign: "winter-sale",
};

export function filterValueLabel(key: FilterKey, value: string) {
  if (key === "channel") return channelLabel(value);
  if (key === "device_type") return titleCase(value);
  if (key === "country") return countryName(value);
  return value;
}

/** "Filter" button with the add-filter form. */
export function FilterButton() {
  const { addFilter, filters } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<FilterKey>("path");
  const [op, setOp] = useState<FilterOp>("eq");
  const [value, setValue] = useState("");
  const hints = VALUE_HINTS[key];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Add filter">
          <ListFilter className="text-muted-foreground" />
          Filter
          {filters.length > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] leading-[18px] text-primary-foreground tabular">{filters.length}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-4">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const v = value.trim();
            if (!v) return;
            addFilter({ key, op, value: v });
            setValue("");
            setOpen(false);
          }}
        >
          <p className="text-[13px] text-muted-foreground">Show only visits that match. Applies to every report that supports filters.</p>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div className="space-y-1.5">
              <Label>Show visits where</Label>
              <SimpleSelect
                ariaLabel="Filter property"
                value={key}
                onValueChange={(k) => {
                  setKey(k);
                  setValue("");
                }}
                options={PICKER_ORDER.filter((k) => (FILTER_KEYS as readonly string[]).includes(k)).map((k) => ({ value: k, label: FILTER_LABEL[k] }))}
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
            <Input
              id="filter-value"
              aria-label="Value"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={PLACEHOLDER[key] ?? "Value"}
              autoFocus
            />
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
  if (!filters.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
      {filters.map((f, i) => (
        <span key={`${f.key}-${f.op}-${f.value}-${i}`} className="inline-flex h-7 items-center gap-1 rounded-md bg-accent pl-2.5 pr-1 text-[13px] text-accent-foreground">
          <span>{FILTER_LABEL[f.key] ?? titleCase(f.key)}</span>
          <span className="opacity-70">{OP_LABEL[f.op]}</span>
          <span className="max-w-48 truncate font-semibold">{filterValueLabel(f.key, f.value)}</span>
          <button
            type="button"
            onClick={() => removeFilter(i)}
            className="ml-0.5 cursor-pointer rounded p-1 hover:bg-primary/15"
            aria-label={`Remove filter ${FILTER_LABEL[f.key] ?? f.key} ${OP_LABEL[f.op]} ${f.value}`}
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
