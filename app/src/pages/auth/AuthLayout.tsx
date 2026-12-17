import type { ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";

/** Questions the product answers, in the words people ask them. */
const QUESTIONS = [
  "Where did today's visitors come from?",
  "Why do people leave at checkout?",
  "Which button do they keep clicking that does nothing?",
  "Is the new page faster on phones?",
];

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="hidden flex-col justify-between bg-[#18202c] p-12 text-white lg:flex dark:border-r dark:bg-card">
        <Logo inverted />
        <div>
          <p className="mb-5 text-[15px] text-white/60">InsightFlow answers questions like</p>
          <ul className="space-y-4">
            {QUESTIONS.map((q) => (
              <li key={q} className="max-w-[24ch] text-[26px] font-medium leading-[1.2] tracking-[-0.01em] text-white/90">
                {q}
              </li>
            ))}
          </ul>
        </div>
        <p className="max-w-sm text-[14px] text-white/60">
          Visits, recordings, heatmaps and funnels for your website or app. What people type is hidden by default.
        </p>
      </div>
      <div className="flex flex-col">
        <div className="flex items-center justify-between p-4">
          <div className="lg:invisible">
            <Logo />
          </div>
          <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 pb-16">
          <div className="w-full max-w-[380px]">
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.015em]">{title}</h1>
            <p className="mt-1.5 text-[14.5px] text-muted-foreground">{subtitle}</p>
            <div className="mt-8">{children}</div>
            <div className="mt-8 text-[14px] text-muted-foreground">{footer}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-md bg-destructive/10 px-3 py-2.5 text-[13.5px] text-destructive">
      {message}
    </div>
  );
}
