import { Monitor, Smartphone, Tablet } from "lucide-react";

export function DeviceIcon({ type, className }: { type: string | null | undefined; className?: string }) {
  if (type === "mobile") return <Smartphone className={className} aria-label="Mobile" />;
  if (type === "tablet") return <Tablet className={className} aria-label="Tablet" />;
  return <Monitor className={className} aria-label={type ?? "Desktop"} />;
}
