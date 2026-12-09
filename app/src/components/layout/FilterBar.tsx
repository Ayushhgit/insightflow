import { useState } from "react";
import { ListFilter, Plus, X } from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { FILTER_KEYS, type FilterKey, type FilterOp } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SimpleSelect } from "@/components/ui/select";
import { channelLabel, titleCase } from "@/lib/format";

export const OP_LABEL: Record<FilterOp, string> = { eq: "is", neq: "is not", contains: "contains" };

const VALUE_HINTS: Partial<Record<FilterKey, string[]>> = {
  device_type: ["desktop", "tablet", "mobile"],
  channel: ["direct", "organic_search", "social", "referral", "paid", "email"],
};

export function filterValueLabel(key: FilterKey, value: string) {
  return key === "channel" ? channelLabel(value) : value;
}

export function FilterBar() {
  const { filters, addFilter, removeFilter, setFilters } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<FilterKey>("path");
  const [op, setOp] = useState<FilterOp>("eq");
  const [value, setValue] = useState("");
  const hints = VALUE_HINTS[key];

  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1.5">
      <ListFilter className="size-3.5 text-muted-foreground" aria-hidden />
      {filters.length === 0 && <span className="text-xs text-muted-foreground">No filters</span>}
      {filters.map((f, i) => (
        <span
          key={`${f.key}-${f.op}-${f.value}-${i}`}
          className="inline-flex h-6 items-center gap-1 rounded-full border bg-card pl-2.5 pr-1 text-xs shadow-xs"
        >
          <span className="text-muted-foreground">{titleCase(f.key)}</span>
          <span className="font-medium text-primary">{OP_LABEL[f.op]}</span>
          <span className="max-w-40 truncate font-medium">{filterValueLabel(f.key, f.value)}</span>
          <button
            type="button"
            onClick={() => removeFilter(i)}
            className="ml-0.5 cursor-pointer rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Remove filter ${f.key} ${OP_LABEL[f.op]} ${f.value}`}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className="h-6 rounded-full px-2 text-xs">
            <Plus className="size-3" /> Add filter
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80">
          <form
            className="space-y-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              const v = value.trim();
              if (!v) return;
              addFilter({ key, op, value: v });
              setValue("");
              setOpen(false);
            }}
          >
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <div className="space-y-1">
                <Label>Property</Label>
                <SimpleSelect
                  ariaLabel="Filter property"
                  value={key}
                  onValueChange={(k) => {
                    setKey(k);
                    setValue("");
                  }}
                  options={FILTER_KEYS.map((k) => ({ value: k, label: titleCase(k) }))}
                />
              </div>
              <div className="space-y-1">
                <Label>Operator</Label>
                <SimpleSelect
                  ariaLabel="Filter operator"
                  className="w-28"
                  value={op}
                  onValueChange={setOp}
                  options={(["eq", "neq", "contains"] as FilterOp[]).map((o) => ({ value: o, label: OP_LABEL[o] }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="filter-value">Value</Label>
              <Input
                id="filter-value"
                list={hints ? "filter-hints" : undefined}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={key === "path" ? "/pricing" : key === "country" ? "US" : "value"}
                autoFocus
              />
              {hints && (
                <datalist id="filter-hints">
                  {hints.map((h) => (
                    <option key={h} value={h} />
                  ))}
                </datalist>
              )}
            </div>
            <Button type="submit" size="sm" className="w-full" disabled={!value.trim()}>
              Apply filter
            </Button>
          </form>
        </PopoverContent>
      </Popover>
      {filters.length > 1 && (
        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs text-muted-foreground" onClick={() => setFilters([])}>
          Clear all
        </Button>
      )}
    </div>
  );
}
