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

export const NAV: { to: string; label: string; icon: LucideIcon; group?: string }[] = [
  { to: "/overview", label: "Overview", icon: LayoutGrid },
  { to: "/traffic", label: "Traffic", icon: BarChart3 },
  { to: "/engagement", label: "Engagement", icon: Activity },
  { to: "/sessions", label: "Sessions", icon: PlayCircle, group: "Behavior" },
  { to: "/heatmaps", label: "Heatmaps", icon: Flame, group: "Behavior" },
  { to: "/events", label: "Events", icon: MousePointerClick, group: "Behavior" },
  { to: "/funnels", label: "Funnels", icon: FunnelIcon, group: "Product" },
  { to: "/retention", label: "Retention", icon: Repeat, group: "Product" },
  { to: "/journeys", label: "User Journeys", icon: Route, group: "Product" },
  { to: "/performance", label: "Performance", icon: Gauge, group: "Product" },
  { to: "/ai", label: "AI Insights", icon: Sparkles, group: "Workspace" },
  { to: "/dashboards", label: "Dashboards", icon: LayoutDashboard, group: "Workspace" },
  { to: "/settings", label: "Settings", icon: Settings, group: "Workspace" },
];

export const BrandIcon = Zap;
