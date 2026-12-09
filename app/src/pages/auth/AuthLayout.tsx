import type { ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden border-r bg-sidebar lg:flex lg:flex-col lg:justify-between lg:p-10">
        <Logo />
        <svg viewBox="0 0 600 400" className="absolute inset-x-0 top-1/2 -translate-y-1/2 opacity-80" aria-hidden>
          {Array.from({ length: 14 }).map((_, i) => (
            <path
              key={i}
              d={`M-20 ${250 - i * 6} C 120 ${260 - i * 14}, 200 ${120 + i * 4}, 320 ${160 + i * 3} S 520 ${70 + i * 9}, 640 ${90 + i * 5}`}
              fill="none"
              stroke="var(--primary)"
              strokeOpacity={0.08 + i * 0.035}
              strokeWidth={1.2}
            />
          ))}
          <circle cx="320" cy="171" r="5" fill="var(--highlight)" />
        </svg>
        <div className="relative max-w-md">
          <p className="text-2xl font-semibold leading-snug tracking-tight">
            See how people actually move through your product.
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            Replays, heatmaps, funnels, retention and journeys in one calm workspace — with privacy masking on by default.
          </p>
        </div>
      </div>
      <div className="flex flex-col">
        <div className="flex justify-between p-4">
          <div className="lg:invisible">
            <Logo />
          </div>
          <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label="Toggle theme">
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </div>
        <div className="flex flex-1 items-center justify-center px-4 pb-16">
          <div className="w-full max-w-sm">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">{subtitle}</p>
            <div className="mt-6">{children}</div>
            <div className="mt-6 text-center text-[13px] text-muted-foreground">{footer}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs text-destructive">
      {message}
    </div>
  );
}
