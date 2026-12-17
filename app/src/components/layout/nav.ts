import {
  Activity,
  BarChart3,
  Filter as FunnelIcon,
  Flame,
  Gauge,
  LayoutDashboard,
  LayoutGrid,
  MousePointerClick,
  PlayCircle,
  Repeat,
  Route,
  Settings,
  Sparkles,
  Zap,
  type LucideIcon,
} from "lucide-react";

/** `app`: the label in app projects, where it differs. */
export const NAV: { to: string; label: string; app?: string; icon: LucideIcon; group?: string }[] = [
  { to: "/overview", label: "Overview", icon: LayoutGrid },
  { to: "/traffic", label: "Traffic", app: "Audience", icon: BarChart3 },
  { to: "/engagement", label: "Engagement", icon: Activity },
  { to: "/performance", label: "Performance", icon: Gauge },
  { to: "/sessions", label: "Sessions", icon: PlayCircle, group: "Behavior" },
  { to: "/heatmaps", label: "Heatmaps", icon: Flame, group: "Behavior" },
  { to: "/journeys", label: "Journeys", icon: Route, group: "Behavior" },
  { to: "/events", label: "Events", icon: MousePointerClick, group: "Behavior" },
  { to: "/funnels", label: "Funnels", icon: FunnelIcon, group: "Conversion" },
  { to: "/retention", label: "Retention", icon: Repeat, group: "Conversion" },
  { to: "/ai", label: "Ask AI", icon: Sparkles, group: "Workspace" },
  { to: "/dashboards", label: "Dashboards", icon: LayoutDashboard, group: "Workspace" },
  { to: "/settings", label: "Settings", icon: Settings, group: "Workspace" },
];

export const BrandIcon = Zap;
