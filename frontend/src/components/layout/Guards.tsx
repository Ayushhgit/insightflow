import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2, LogOut, RefreshCw } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { WorkspaceProvider, useWorkspace } from "@/hooks/useWorkspace";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/common/StateViews";
import { errorMessage } from "@/api/client";
import { PageFallback } from "./AppShell";
import { Logo } from "./Logo";

export function FullPageLoader({ label = "Loading workspace…" }: { label?: string }) {
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-4">
      <Logo />
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> {label}
      </div>
    </div>
  );
}

/** Requires a token and a successful GET /auth/me; provides workspace context. */
export function Protected() {
  const { isAuthenticated, me, meLoading, meError, refetchMe, logout } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (meLoading || (!me && !meError)) return <FullPageLoader />;
  if (meError || !me) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <Logo />
        <div className="text-sm font-medium">Couldn't load your account</div>
        <div className="max-w-md text-xs text-muted-foreground">{errorMessage(meError)}</div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void refetchMe()}>
            <RefreshCw /> Retry
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void logout()}>
            <LogOut /> Sign out
          </Button>
        </div>
      </div>
    );
  }
  return (
    <WorkspaceProvider me={me}>
      <Outlet />
    </WorkspaceProvider>
  );
}

export function PublicOnly() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (isAuthenticated) {
    const next = new URLSearchParams(location.search).get("next");
    return <Navigate to={next && next.startsWith("/") ? next : "/overview"} replace />;
  }
  return <Outlet />;
}

/** Analytics routes need a selected project; otherwise route to onboarding. */
export function ProjectGate() {
  const { projectsLoading, projectsError, project, orgId } = useWorkspace();
  if (projectsLoading) return <PageFallback />;
  if (projectsError && !project) return <ErrorState error={projectsError} />;
  if (!project) return <Navigate to={`/onboarding?org=${orgId ?? ""}&step=project`} replace />;
  return <Outlet />;
}
