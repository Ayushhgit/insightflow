import { Suspense, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { LoadingRows } from "@/components/common/StateViews";
import { Sidebar } from "./Sidebar";
import { OrgSelector, ProjectSelector } from "./WorkspaceSwitcher";
import { DateRangePicker } from "./DateRangePicker";
import { FilterBar } from "./FilterBar";

const NO_SCOPE = ["/settings"];
const NO_FILTERS = ["/settings", "/ai", "/sessions/"];

export function PageFallback() {
  return (
    <div className="space-y-4 py-2">
      <LoadingRows rows={3} className="max-w-md" />
      <LoadingRows rows={8} />
    </div>
  );
}

export function AppShell() {
  const location = useLocation();
  const { organizations } = useWorkspace();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("if_sidebar_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("if_sidebar_collapsed", collapsed ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  if (!organizations.length) return <Navigate to="/onboarding" replace />;

  const showScope = !NO_SCOPE.some((p) => location.pathname.startsWith(p));
  const showFilters = !NO_FILTERS.some((p) => location.pathname.startsWith(p));

  return (
    <div className="flex min-h-screen">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
          <div className="flex h-13 items-center gap-1 px-3 lg:px-5">
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu />
            </Button>
            <OrgSelector />
            <span className="text-muted-foreground/50" aria-hidden>
              /
            </span>
            <ProjectSelector />
            <div className="flex-1" />
            {showScope && <DateRangePicker />}
          </div>
          {showScope && showFilters && (
            <div className="border-t border-dashed px-3 py-1.5 lg:px-5">
              <FilterBar />
            </div>
          )}
        </header>
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-5 lg:px-6">
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
