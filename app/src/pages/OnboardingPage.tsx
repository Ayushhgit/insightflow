import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Globe, Loader2, Radio, RefreshCw, Smartphone } from "lucide-react";
import { orgApi, projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { ProjectKind } from "@/api/types";
import { useAuth } from "@/hooks/useAuth";
import { hasRole, useWorkspace } from "@/hooks/useWorkspace";
import { Logo } from "@/components/layout/Logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/select";
import { CodeBlock } from "@/components/common/CopyButton";
import { AgentSetup } from "@/features/install/AgentSetup";
import { AppInstall } from "@/features/install/AppInstall";
import { trackerOrigin } from "@/features/install/agentPrompt";
import { ErrorState, LoadingRows } from "@/components/common/StateViews";
import { FormError } from "./auth/AuthLayout";
import { fmtInt, fmtRelative } from "@/lib/format";
import { termsFor } from "@/lib/terms";
import { cn } from "@/lib/utils";
import { pathOf } from "../../shared/model";

type Step = "org" | "project" | "install";

function Stepper({ step }: { step: Step }) {
  const steps: { id: Step; label: string }[] = [
    { id: "org", label: "Organization" },
    { id: "project", label: "Site or app" },
    { id: "install", label: "Install" },
  ];
  const idx = steps.findIndex((s) => s.id === step);
  return (
    <ol className="mb-8 flex items-center gap-3" aria-label="Setup progress">
      {steps.map((s, i) => (
        <li key={s.id} className="flex flex-1 items-center gap-2">
          <span
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold",
              i < idx && "border-primary bg-primary text-primary-foreground",
              i === idx && "border-primary text-primary",
              i > idx && "text-muted-foreground",
            )}
            aria-current={i === idx ? "step" : undefined}
          >
            {i < idx ? <CheckCircle2 className="size-4" /> : i + 1}
          </span>
          <span className={cn("whitespace-nowrap text-[13.5px] font-medium", i > idx && "text-muted-foreground")}>{s.label}</span>
          {i < steps.length - 1 && <span className="h-px flex-1 bg-border" />}
        </li>
      ))}
    </ol>
  );
}

const KINDS: { kind: ProjectKind; label: string; hint: string; icon: typeof Globe }[] = [
  { kind: "web", label: "Website", hint: "Anything that opens in a browser", icon: Globe },
  { kind: "app", label: "App", hint: "Phone or desktop, any framework", icon: Smartphone },
];

/** Website or app: decides which words, reports and install steps the project gets. It can't be changed later. */
function KindChoice({ value, onChange }: { value: ProjectKind; onChange: (k: ProjectKind) => void }) {
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="sr-only">Website or app</legend>
      {KINDS.map(({ kind, label, hint, icon: Icon }) => (
        <label
          key={kind}
          className={cn(
            "flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50",
            value === kind ? "border-primary bg-accent" : "hover:bg-secondary/60",
          )}
        >
          <input type="radio" name="kind" value={kind} checked={value === kind} onChange={() => onChange(kind)} className="sr-only" />
          <Icon className={cn("size-5 shrink-0", value === kind ? "text-primary" : "text-muted-foreground")} aria-hidden />
          <span>
            <span className="block text-[14px] font-medium">{label}</span>
            <span className="block text-[13px] text-muted-foreground">{hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export default function OnboardingPage() {
  const { me, refetchMe } = useAuth();
  const { organizations } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const urlStep = params.get("step") as Step | null;
  const urlOrg = params.get("org");
  const projectId = params.get("project");
  const step: Step = !organizations.length ? "org" : urlStep === "install" && projectId ? "install" : urlStep === "org" ? "org" : "project";

  const [orgId, setOrgId] = useState<string>(() => (urlOrg && organizations.some((o) => o.id === urlOrg) ? urlOrg : (organizations[0]?.id ?? "")));
  useEffect(() => {
    if (!orgId && organizations[0]) setOrgId(organizations[0].id);
  }, [orgId, organizations]);

  const [orgName, setOrgName] = useState(me ? `${me.user.name}'s Org` : "");
  const [kind, setKind] = useState<ProjectKind>(params.get("kind") === "app" ? "app" : "web");
  const [projectName, setProjectName] = useState("");
  const [domain, setDomain] = useState("");
  const isApp = kind === "app";
  const complete = !!projectName.trim() && !!orgId && (isApp || !!domain.trim());

  const createOrg = useMutation({
    mutationFn: () => orgApi.create(orgName.trim()),
    onSuccess: async (org) => {
      await refetchMe();
      setOrgId(org.id);
      setParams({ org: org.id, step: "project" });
    },
  });

  const createProject = useMutation({
    mutationFn: () =>
      projectApi.create(
        orgId,
        kind,
        projectName.trim(),
        domain
          .trim()
          .replace(/^https?:\/\//, "")
          .replace(/\/.*$/, ""),
      ),
    onSuccess: async (p) => {
      await qc.invalidateQueries({ queryKey: ["projects"] });
      setParams({ org: p.organization_id, project: p.id, step: "install" });
    },
  });

  const role = organizations.find((o) => o.id === orgId)?.role ?? null;
  const canCreateProject = hasRole(role, "admin");

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-4 py-10 sm:py-14">
        <div className="mb-8 flex items-center justify-between">
          <Logo />
          {organizations.length > 0 && (
            <Button variant="ghost" size="sm" asChild>
              <Link to="/overview">Back to dashboard</Link>
            </Button>
          )}
        </div>
        <Stepper step={step} />

        {step === "org" && (
          <Card>
            <CardHeader className="flex-col items-start">
              <CardTitle className="text-[20px]">Name your organization</CardTitle>
              <CardDescription className="text-[14px]">
                Usually your company or team. It holds your sites and apps, teammates and billing.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (orgName.trim()) createOrg.mutate();
                }}
              >
                <FormError message={createOrg.isError ? errorMessage(createOrg.error) : null} />
                <div className="space-y-1.5">
                  <Label htmlFor="org-name">Organization name</Label>
                  <Input id="org-name" required value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                </div>
                <div className="flex justify-between">
                  {organizations.length > 0 ? (
                    <Button type="button" variant="ghost" onClick={() => setParams({ step: "project" })}>
                      Use an existing organization
                    </Button>
                  ) : (
                    <span />
                  )}
                  <Button type="submit" loading={createOrg.isPending} disabled={!orgName.trim()}>
                    Continue <ArrowRight />
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {step === "project" && (
          <Card>
            <CardHeader className="flex-col items-start">
              <CardTitle className="text-[20px]">What do you want to track?</CardTitle>
              <CardDescription className="text-[14px]">Add one site or app now. You can add more later from the switcher.</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (complete) createProject.mutate();
                }}
              >
                <FormError message={createProject.isError ? errorMessage(createProject.error) : null} />
                <KindChoice
                  value={kind}
                  onChange={(k) => {
                    setKind(k);
                    createProject.reset();
                  }}
                />
                <div className="space-y-1.5">
                  <Label>Organization</Label>
                  <div className="flex gap-2">
                    <SimpleSelect
                      ariaLabel="Organization"
                      value={orgId || undefined}
                      onValueChange={setOrgId}
                      options={organizations.map((o) => ({ value: o.id, label: `${o.name} (${o.role})` }))}
                      placeholder="Select organization"
                    />
                    <Button type="button" variant="outline" onClick={() => setParams({ step: "org" })}>
                      New
                    </Button>
                  </div>
                  {!canCreateProject && orgId && (
                    <p className="text-[13px] text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]">
                      You're a {role} in this organization. Ask an admin or owner to add sites and apps, or create your own organization.
                    </p>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="p-name">{isApp ? "App name" : "Site name"}</Label>
                    <Input id="p-name" required placeholder="My shop" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="p-domain">{isApp ? "App ID (optional)" : "Domain"}</Label>
                    <Input
                      id="p-domain"
                      required={!isApp}
                      placeholder={isApp ? "com.example.shop" : "example.com"}
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      aria-describedby={isApp ? "p-domain-hint" : undefined}
                    />
                    {isApp && (
                      <p id="p-domain-hint" className="text-[13px] text-muted-foreground">
                        The bundle ID or package name. You can add it later.
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" loading={createProject.isPending} disabled={!complete || !canCreateProject}>
                    {isApp ? "Add app" : "Add site"} <ArrowRight />
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {step === "install" && projectId && (
          <InstallStep projectId={projectId} onDone={() => navigate(`/overview?org=${params.get("org") ?? ""}&project=${projectId}`)} />
        )}
      </div>
    </div>
  );
}

export function InstallStep({ projectId, onDone }: { projectId: string; onDone?: () => void }) {
  const projectQ = useQuery({ queryKey: ["project", projectId], queryFn: () => projectApi.get(projectId) });
  const [polling, setPolling] = useState(false);
  const statusQ = useQuery({
    queryKey: ["install-status", projectId],
    queryFn: () => projectApi.installStatus(projectId),
    enabled: polling,
    refetchInterval: (q) => (q.state.data?.installed ? false : 3000),
  });
  const status = statusQ.data;

  if (projectQ.isPending) return <LoadingRows rows={8} />;
  if (projectQ.isError) return <ErrorState error={projectQ.error} onRetry={() => projectQ.refetch()} />;
  const p = projectQ.data;
  const t = termsFor(p.kind);
  const isApp = p.kind === "app";

  return (
    <div className="space-y-4">
      <AgentSetup project={p} />
      {isApp ? (
        <AppInstall name={p.name} appId={p.domain} publicKey={p.public_key} origin={trackerOrigin(p.snippet, window.location.origin)} />
      ) : (
        <Card>
          <CardHeader className="flex-col items-start">
            <CardTitle className="text-[17px]">Add the snippet to {p.domain}</CardTitle>
            <CardDescription className="text-[14px]">
              Paste this into the <code className="font-mono">&lt;head&gt;</code> of every page. If your site is built with a JavaScript bundler, use
              the npm version instead.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <CodeBlock label="HTML" code={p.snippet} />
            <CodeBlock label="npm" code={p.npm_snippet} />
            <p className="text-[13px] text-muted-foreground">
              The key in the snippet (<code className="font-mono">{p.public_key}</code>) is public and safe to put in your pages.
            </p>
          </CardContent>
        </Card>
      )}

      <Card className="@container">
        <CardHeader className="flex-col items-start gap-3 @lg:flex-row @lg:items-center">
          <div>
            <CardTitle className="text-[17px]">Check it works</CardTitle>
            <CardDescription className="text-[14px]">
              {isApp
                ? "Run the app with InsightFlow in it and open a screen or two. We'll watch for the first session."
                : "After installing, open your site in a browser. We'll watch for the first visit."}
            </CardDescription>
          </div>
          {!polling ? (
            <Button onClick={() => setPolling(true)}>
              <Radio /> Start checking
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => statusQ.refetch()} disabled={statusQ.isFetching}>
              <RefreshCw className={cn(statusQ.isFetching && "animate-spin")} /> Check now
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!polling ? (
            <p className="text-[13.5px] text-muted-foreground">
              Press “Start checking” once {isApp ? "the app is running" : "the snippet is on your site"}.
            </p>
          ) : statusQ.isError && !status ? (
            <ErrorState error={statusQ.error} onRetry={() => statusQ.refetch()} compact />
          ) : !status ? (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Checking
            </div>
          ) : status.installed ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[13px] font-medium text-success">
                <CheckCircle2 className="size-4" /> It works. {t.Visits} are arriving.
              </div>
              <dl className="grid grid-cols-1 gap-2 text-[13px] sm:grid-cols-3">
                <div className="rounded-md border p-2">
                  <dt className="text-muted-foreground">Events received</dt>
                  <dd className="text-[15px] font-semibold">{fmtInt(status.events_received)}</dd>
                </div>
                <div className="rounded-md border p-2">
                  <dt className="text-muted-foreground">Last event</dt>
                  <dd className="text-[15px] font-semibold">{fmtRelative(status.last_event_at)}</dd>
                </div>
                <div className="rounded-md border p-2">
                  <dt className="text-muted-foreground">Last {t.page}</dt>
                  <dd className="truncate text-[15px] font-semibold" title={status.last_url ?? undefined}>
                    {(isApp && status.last_url ? t.pageName(pathOf(status.last_url)) : status.last_url) ?? "—"}
                  </dd>
                </div>
              </dl>
              {onDone && (
                <Button onClick={onDone}>
                  Open dashboard <ArrowRight />
                </Button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3 text-[13px]">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-warning opacity-60" />
                <span className="relative inline-flex size-2.5 rounded-full bg-warning" />
              </span>
              <span>
                Waiting for the first {t.visit}. <span className="text-muted-foreground">{fmtInt(status.events_received)} events so far.</span>
              </span>
            </div>
          )}
        </CardContent>
      </Card>
      {onDone && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-[13px] text-muted-foreground">
            {isApp ? "These steps stay in Settings, under App." : "The snippet stays in Settings, under Site."}
          </span>
          <Button variant="ghost" onClick={onDone}>
            Skip for now
          </Button>
        </div>
      )}
    </div>
  );
}
