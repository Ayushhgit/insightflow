import { useEffect, useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PRESETS, isValidDay, rangeLabel, todayUtc } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function DateRangePicker() {
  const { preset, from, to, setRange } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [cf, setCf] = useState(from);
  const [ct, setCt] = useState(to);
  useEffect(() => {
    if (open) {
      setCf(from);
      setCt(to);
    }
  }, [open, from, to]);
  const valid = isValidDay(cf) && isValidDay(ct) && cf <= ct;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5" aria-label="Date range">
          <CalendarDays className="text-muted-foreground" />
          <span>{rangeLabel(preset, from, to)}</span>
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <div className="grid grid-cols-2 gap-1">
          {PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => {
                setRange(p.value);
                setOpen(false);
              }}
              className={cn(
                "cursor-pointer rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-muted",
                preset === p.value && "bg-accent font-medium text-accent-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="mt-3 border-t pt-3">
          <div className="mb-2 text-xs font-medium text-muted-foreground">Custom range (UTC)</div>
          <form
            className="grid grid-cols-2 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid) return;
              setRange("custom", cf, ct);
              setOpen(false);
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="dr-from">From</Label>
              <Input id="dr-from" type="date" value={cf} max={todayUtc()} onChange={(e) => setCf(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="dr-to">To</Label>
              <Input id="dr-to" type="date" value={ct} max={todayUtc()} onChange={(e) => setCt(e.target.value)} />
            </div>
            {!valid && <p className="col-span-2 text-[11px] text-destructive">"From" must be on or before "To".</p>}
            <Button type="submit" size="sm" className="col-span-2" disabled={!valid}>
              Apply
            </Button>
          </form>
        </div>
      </PopoverContent>
    </Popover>
  );
}
