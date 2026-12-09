import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { AuthProvider } from "@/hooks/useAuth";
import { ThemeProvider } from "@/lib/theme";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/layout/AppShell";
import { FullPageLoader, ProjectGate, Protected, PublicOnly } from "@/components/layout/Guards";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";

const LoginPage = lazy(() => import("@/pages/auth/LoginPage"));
const RegisterPage = lazy(() => import("@/pages/auth/RegisterPage"));
const OnboardingPage = lazy(() => import("@/pages/OnboardingPage"));
const OverviewPage = lazy(() => import("@/pages/OverviewPage"));
const TrafficPage = lazy(() => import("@/pages/TrafficPage"));
const EngagementPage = lazy(() => import("@/pages/EngagementPage"));
const SessionsPage = lazy(() => import("@/pages/SessionsPage"));
const SessionDetailPage = lazy(() => import("@/pages/SessionDetailPage"));
const HeatmapsPage = lazy(() => import("@/pages/HeatmapsPage"));
const EventsPage = lazy(() => import("@/pages/EventsPage"));
const FunnelsPage = lazy(() => import("@/pages/FunnelsPage"));
const RetentionPage = lazy(() => import("@/pages/RetentionPage"));
const JourneysPage = lazy(() => import("@/pages/JourneysPage"));
const PerformancePage = lazy(() => import("@/pages/PerformancePage"));
const AIInsightsPage = lazy(() => import("@/pages/AIInsightsPage"));
const DashboardsPage = lazy(() => import("@/pages/DashboardsPage"));
const DashboardViewPage = lazy(() => import("@/pages/DashboardViewPage"));
const SettingsPage = lazy(() => import("@/pages/settings/SettingsPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) return false;
        return count < 1;
      },
    },
    mutations: { retry: false },
  },
});

function RootBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  return <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>;
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider delayDuration={250}>
            <BrowserRouter>
              <RootBoundary>
                <Suspense fallback={<FullPageLoader label="Loading…" />}>
                  <Routes>
                    <Route element={<PublicOnly />}>
                      <Route path="/login" element={<LoginPage />} />
                      <Route path="/register" element={<RegisterPage />} />
                    </Route>
                    <Route element={<Protected />}>
                      <Route path="/onboarding" element={<OnboardingPage />} />
                      <Route element={<AppShell />}>
                        <Route index element={<Navigate to="/overview" replace />} />
                        <Route element={<ProjectGate />}>
                          <Route path="/overview" element={<OverviewPage />} />
                          <Route path="/traffic" element={<TrafficPage />} />
                          <Route path="/engagement" element={<EngagementPage />} />
                          <Route path="/sessions" element={<SessionsPage />} />
                          <Route path="/sessions/:sessionId" element={<SessionDetailPage />} />
                          <Route path="/heatmaps" element={<HeatmapsPage />} />
                          <Route path="/events" element={<EventsPage />} />
                          <Route path="/funnels" element={<FunnelsPage />} />
                          <Route path="/retention" element={<RetentionPage />} />
                          <Route path="/journeys" element={<JourneysPage />} />
                          <Route path="/performance" element={<PerformancePage />} />
                          <Route path="/ai" element={<AIInsightsPage />} />
                          <Route path="/dashboards" element={<DashboardsPage />} />
                          <Route path="/dashboards/:dashboardId" element={<DashboardViewPage />} />
                        </Route>
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route path="*" element={<NotFoundPage />} />
                      </Route>
                    </Route>
                  </Routes>
                </Suspense>
              </RootBoundary>
            </BrowserRouter>
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
