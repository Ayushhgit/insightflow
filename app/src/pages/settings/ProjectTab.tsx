import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, RotateCw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { analyticsApi, projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { Project, ProjectSettings } from "@/api/types";
import { hasRole, useWorkspace } from "@/hooks/useWorkspace";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { termsFor } from "@/lib/terms";
import { InstallStep } from "../OnboardingPage";
import { FormError } from "../auth/AuthLayout";
import { TagInput } from "@/components/common/TagInput";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SimpleSelect } from "@/components/ui/select";

const DEFAULTS: ProjectSettings = {
  replay_enabled: false,
  replay_sample_rate: 1,
  sample_rate: 1,
  capture_clicks: true,
  capture_scroll: true,
  capture_mousemove: true,
  capture_errors: true,
  capture_performance: true,
  mask_all_inputs: true,
  mask_all_text: false,
  mask_selectors: [],
  block_selectors: [],
  allowed_domains: [],
  conversion_events: [],
  retention_days: 365,
  respect_dnt: true,
  require_consent: false,
  store_ip: true,
};

function Row({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center sm:gap-6">
      <div>
        <Label htmlFor={htmlFor} className="text-[14px]">
          {label}
        </Label>
        {hint && <p className="mt-1 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-4">
      <div>
        <Label htmlFor={id} className="text-[14px]">
          {label}
        </Label>
        {hint && <p className="mt-1 text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

function PercentInput({ id, value, onChange, disabled }: { id: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Input
        id={id}
        type="number"
        min={0}
        max={100}
        step={1}
        className="w-24"
        disabled={disabled}
        value={Math.round((value ?? 0) * 1000) / 10}
        onChange={(e) => onChange(Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100)}
      />
      <span className="text-[13px] text-muted-foreground">%</span>
    </div>
  );
}

function SettingsForm({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const qc = useQueryClient();
  const [name, setName] = useState(project.name);
  const [domain, setDomain] = useState(project.domain);
  const [s, setS] = useState<ProjectSettings>({ ...DEFAULTS, ...(project.settings ?? {}) });
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setName(project.name);
    setDomain(project.domain);
    setS({ ...DEFAULTS, ...(project.settings ?? {}) });
  }, [project]);
  const eventsQ = useScopedQuery("events", analyticsApi.events);
  const set = <K extends keyof ProjectSettings>(k: K, v: ProjectSettings[K]) => {
    setSaved(false);
    setS((x) => ({ ...x, [k]: v }));
  };
  const original = useMemo(() => JSON.stringify({ n: project.name, d: project.domain, s: { ...DEFAULTS, ...(project.settings ?? {}) } }), [project]);
  const dirty = JSON.stringify({ n: name, d: domain, s }) !== original;

  const save = useMutation({
    mutationFn: () => projectApi.update(project.id, { name: name.trim(), domain: domain.trim(), settings: s }),
    onSuccess: (p) => {
      setSaved(true);
      qc.setQueryData(["project", project.id], p);
      void qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
  const dis = !canEdit;
  const t = termsFor(project.kind);
  const isApp = project.kind === "app";

  // Things only a web page has. In an app they matter when it is built with web technology, so they get a card of their own.
  const pageTracking = (
    <>
      <ToggleRow id="ps-scroll" label="Scroll depth" checked={s.capture_scroll} onChange={(v) => set("capture_scroll", v)} disabled={dis} />
      <ToggleRow
        id="ps-move"
        label="Mouse movement"
        hint="Needed for movement heatmaps."
        checked={s.capture_mousemove}
        onChange={(v) => set("capture_mousemove", v)}
        disabled={dis}
      />
    </>
  );
  const pagePrivacy = (
    <>
      <Row label="Hide text in these elements" hint="CSS selectors. Their text is hidden in recordings.">
        <TagInput
          id="ps-mask-sel"
          value={s.mask_selectors}
          onChange={(v) => set("mask_selectors", v)}
          placeholder=".account-balance, [data-private]"
          disabled={dis}
        />
      </Row>
      <Row label="Don't record these elements" hint="CSS selectors. They appear as a blank placeholder.">
        <TagInput
          id="ps-block-sel"
          value={s.block_selectors}
          onChange={(v) => set("block_selectors", v)}
          placeholder="#payment-form, iframe.chat"
          disabled={dis}
        />
      </Row>
      {!isApp && (
        <ToggleRow
          id="ps-dnt"
          label="Respect Do Not Track"
          hint="Visitors whose browser asks not to be tracked are skipped."
          checked={s.respect_dnt}
          onChange={(v) => set("respect_dnt", v)}
          disabled={dis}
        />
      )}
    </>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && canEdit) save.mutate();
      }}
      className="space-y-4"
    >
      {!canEdit && (
        <div className="rounded-md bg-secondary px-4 py-3 text-[13.5px] text-muted-foreground">
          You can view these settings. Ask an admin or owner if something needs to change.
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <Row label={`${t.Site} name`} htmlFor="ps-name" hint="Shown in the switcher and in reports.">
            <Input id="ps-name" value={name} disabled={dis} onChange={(e) => (setSaved(false), setName(e.target.value))} />
          </Row>
          <Row
            label={isApp ? "App ID" : "Domain"}
            htmlFor="ps-domain"
            hint={isApp ? "The bundle ID or package name, such as com.example.shop." : "Your website's address, without https://"}
          >
            <Input id="ps-domain" value={domain} disabled={dis} onChange={(e) => (setSaved(false), setDomain(e.target.value))} />
          </Row>
          <Row
            label="Accept data only from"
            hint={
              isApp
                ? "App IDs allowed to send data. Leave empty to accept data from every app with your key, such as a test version with its own ID."
                : "Addresses allowed to send data (their subdomains too). Leave empty to accept data from any address."
            }
          >
            <TagInput
              id="ps-allowed"
              value={s.allowed_domains}
              onChange={(v) => set("allowed_domains", v)}
              placeholder={isApp ? "com.example.shop, com.example.shop.beta" : "app.example.com, *.example.com"}
              disabled={dis}
            />
          </Row>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>What to track</CardTitle>
            <CardDescription>
              {isApp
                ? "What the SDK records on its own, without extra code. Changes reach an app the next time it talks to the server."
                : "What the tracking snippet records on its own, without extra code."}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <Row
            label={`${t.Visitors} to track`}
            htmlFor="ps-sample"
            hint={`Track a share of ${t.visitors} in very busy ${t.site}s. 100% tracks everyone.`}
          >
            <PercentInput id="ps-sample" value={s.sample_rate} onChange={(v) => set("sample_rate", v)} disabled={dis} />
          </Row>
          <ToggleRow
            id="ps-clicks"
            label={isApp ? "Taps, including rage taps" : "Clicks, including rage and dead clicks"}
            checked={s.capture_clicks}
            onChange={(v) => set("capture_clicks", v)}
            disabled={dis}
          />
          {!isApp && pageTracking}
          <ToggleRow
            id="ps-errors"
            label={isApp ? "Crashes and errors" : "JavaScript errors and files that fail to load"}
            checked={s.capture_errors}
            onChange={(v) => set("capture_errors", v)}
            disabled={dis}
          />
          <ToggleRow
            id="ps-perf"
            label={isApp ? "Start time" : "Page speed"}
            hint={isApp ? "How long the app takes to open, shown under Performance." : "Web vitals and load times, shown under Performance."}
            checked={s.capture_performance}
            onChange={(v) => set("capture_performance", v)}
            disabled={dis}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Session replay</CardTitle>
            <CardDescription>
              Recordings let you watch {t.visits} and show heatmaps on top of the real {t.page}.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <ToggleRow id="ps-replay" label="Record sessions" checked={s.replay_enabled} onChange={(v) => set("replay_enabled", v)} disabled={dis} />
          <Row label="Sessions to record" htmlFor="ps-replay-rate" hint={`Share of tracked ${t.visits} that are recorded.`}>
            <PercentInput
              id="ps-replay-rate"
              value={s.replay_sample_rate}
              onChange={(v) => set("replay_sample_rate", v)}
              disabled={dis || !s.replay_enabled}
            />
          </Row>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-primary" /> Privacy
            </CardTitle>
            <CardDescription>
              {isApp
                ? "Hidden content is removed on the device, before anything is sent. Single views are hidden in the app's code; the steps for that are in the SDK's guide."
                : "Hidden content is removed in the visitor's browser, before anything is sent to us."}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <ToggleRow
            id="ps-mask-inputs"
            label="Hide what people type"
            hint={isApp ? "Text fields are covered in recordings. Passwords always are." : "Form inputs show as asterisks in recordings."}
            checked={s.mask_all_inputs}
            onChange={(v) => set("mask_all_inputs", v)}
            disabled={dis}
          />
          <ToggleRow
            id="ps-mask-text"
            label={`Hide all ${t.page} text`}
            hint="Strictest setting: every piece of text is hidden in recordings."
            checked={s.mask_all_text}
            onChange={(v) => set("mask_all_text", v)}
            disabled={dis}
          />
          {!isApp && pagePrivacy}
          <ToggleRow
            id="ps-store-ip"
            label="Store IP addresses"
            hint={`Shown on each ${t.visit}. Turn off to keep only the city and network. If you keep them, mention it in your privacy policy.`}
            checked={s.store_ip !== false}
            onChange={(v) => set("store_ip", v)}
            disabled={dis}
          />
          <ToggleRow
            id="ps-consent"
            label="Wait for consent"
            hint={
              isApp
                ? "Nothing is stored or sent until the app calls setConsent(true)."
                : "Tracking starts only after your cookie banner calls InsightFlow's consent function."
            }
            checked={s.require_consent}
            onChange={(v) => set("require_consent", v)}
            disabled={dis}
          />
        </CardContent>
      </Card>

      {isApp && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Apps built with web technology</CardTitle>
              <CardDescription>
                For Electron, Tauri, Capacitor, Cordova and web views. Native, React Native and Flutter apps ignore these.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="divide-y pt-0">
            {pageTracking}
            {pagePrivacy}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Goals and data</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <Row label="Conversion events" hint="The events that count as a success, like a signup or a purchase. Used for conversion rate.">
            <TagInput
              id="ps-conv"
              value={s.conversion_events}
              onChange={(v) => set("conversion_events", v)}
              placeholder="signup, purchase"
              disabled={dis}
              suggestions={(eventsQ.data?.events ?? []).map((e) => e.event)}
            />
          </Row>
          <Row label="Keep data for" htmlFor="ps-ret" hint="Events and recordings older than this are deleted.">
            <div className="flex items-center gap-2">
              <Input
                id="ps-ret"
                type="number"
                min={1}
                className="w-28"
                disabled={dis}
                value={s.retention_days}
                onChange={(e) => set("retention_days", Math.max(1, Math.round(Number(e.target.value) || 1)))}
              />
              <span className="text-[13px] text-muted-foreground">days</span>
            </div>
          </Row>
        </CardContent>
      </Card>

      {canEdit && (dirty || saved || save.isError) && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border bg-card/95 px-4 py-2.5 shadow-lg backdrop-blur">
          <FormError message={save.isError ? errorMessage(save.error) : null} />
          <span className="mr-auto text-[13.5px] text-muted-foreground">{saved && !dirty ? "Changes saved" : "You have unsaved changes"}</span>
          <Button
            type="button"
            variant="ghost"
            disabled={!dirty}
            onClick={() => {
              setName(project.name);
              setDomain(project.domain);
              setS({ ...DEFAULTS, ...(project.settings ?? {}) });
            }}
          >
            Discard
          </Button>
          <Button type="submit" disabled={!dirty} loading={save.isPending}>
            <Save /> Save changes
          </Button>
        </div>
      )}
    </form>
  );
}

function TrackingKey({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const qc = useQueryClient();
  const t = termsFor(project.kind);
  const isApp = project.kind === "app";
  const rotate = useMutation({
    mutationFn: () => projectApi.rotateKey(project.id),
    onSuccess: (p) => {
      qc.setQueryData(["project", project.id], p);
      void qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
  return (
    <Card>
      <CardHeader className="items-center">
        <div>
          <CardTitle className="flex items-center gap-1.5">
            <KeyRound className="size-4" /> {t.Site} key
          </CardTitle>
          <CardDescription>Public key in your {isApp ? "app" : "tracking snippet"}. Replacing it stops the old key at once.</CardDescription>
        </div>
        {canEdit && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" loading={rotate.isPending}>
                <RotateCw /> Replace key
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Replace the {t.site} key?</AlertDialogTitle>
                <AlertDialogDescription>
                  {isApp
                    ? "The current key stops working right away. It is built into every copy of your app that people have installed: those stop sending data until people update to a version with the new key."
                    : "The current key stops working right away. Pages using it stop sending data until you update the snippet on your site."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => rotate.mutate()}>Replace key</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardHeader>
      <CardContent>
        <code className="block break-all rounded-md bg-muted px-3 py-2 font-mono text-[13px]">{project.public_key}</code>
        <FormError message={rotate.isError ? errorMessage(rotate.error) : null} />
        {rotate.isSuccess && (
          <p className="mt-2 text-[13px] text-success">
            Key replaced. {isApp ? "Put the new key into your app and release an update." : "Update the snippet on your site."}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function DangerZone({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { orgId } = useWorkspace();
  const [scope, setScope] = useState<"visitor" | "user" | "all">("visitor");
  const [ident, setIdent] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [open, setOpen] = useState(false);
  const [delProjectText, setDelProjectText] = useState("");

  const delData = useMutation({
    mutationFn: () =>
      projectApi.deleteData(project.id, scope === "visitor" ? { visitor_id: ident.trim() } : scope === "user" ? { user_id: ident.trim() } : {}),
    onSuccess: () => {
      setOpen(false);
      setIdent("");
      setConfirmText("");
    },
  });
  const delProject = useMutation({
    mutationFn: () => projectApi.remove(project.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["projects"] });
      navigate(`/overview?org=${orgId ?? ""}`, { replace: true });
    },
  });
  const canSubmit = scope === "all" ? confirmText === "DELETE" : !!ident.trim();
  const t = termsFor(project.kind);

  if (!canEdit) return null;
  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <div>
          <CardTitle className="text-destructive">Danger zone</CardTitle>
          <CardDescription>These can't be undone.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[14px] font-medium">Delete analytics data</div>
            <p className="text-[13px] text-muted-foreground">
              Erase one person's data, for example after a privacy request, or everything for this {t.site}.
            </p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive">
                <Trash2 /> Delete data…
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete analytics data</DialogTitle>
                <DialogDescription>Deletion runs in the background and can't be undone.</DialogDescription>
              </DialogHeader>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (canSubmit) delData.mutate();
                }}
              >
                <FormError message={delData.isError ? errorMessage(delData.error) : null} />
                <div className="space-y-1">
                  <Label>What to delete</Label>
                  <SimpleSelect<"visitor" | "user" | "all">
                    ariaLabel="Deletion scope"
                    value={scope}
                    onValueChange={(v) => {
                      setScope(v);
                      setConfirmText("");
                    }}
                    options={[
                      { value: "visitor", label: project.kind === "app" ? "One installation (visitor ID)" : "One visitor (visitor ID)" },
                      { value: "user", label: "One signed-in user (your user ID)" },
                      { value: "all", label: `All data for this ${t.site}` },
                    ]}
                  />
                </div>
                {scope !== "all" ? (
                  <div className="space-y-1">
                    <Label htmlFor="del-ident">{scope === "visitor" ? "Visitor ID" : "User ID"}</Label>
                    <Input id="del-ident" value={ident} onChange={(e) => setIdent(e.target.value)} className="font-mono text-xs" />
                  </div>
                ) : (
                  <div className="space-y-1">
                    <Label htmlFor="del-confirm">
                      Type <code className="font-mono">DELETE</code> to confirm erasing every event and replay
                    </Label>
                    <Input id="del-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
                  </div>
                )}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="destructive" disabled={!canSubmit} loading={delData.isPending}>
                    Delete data
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        {delData.isSuccess && <p className="text-[13px] text-success">Deletion started. It finishes in the background.</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <div>
            <div className="text-[14px] font-medium">Delete this {t.site}</div>
            <p className="text-[13px] text-muted-foreground">
              Removes the {t.site} from InsightFlow, with its settings, saved reports and all its analytics data.
            </p>
          </div>
          <AlertDialog onOpenChange={() => setDelProjectText("")}>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">
                <Trash2 /> Delete {t.site}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete “{project.name}”?</AlertDialogTitle>
                <AlertDialogDescription>Type the {t.site}'s name to confirm. All of its data is deleted for good.</AlertDialogDescription>
              </AlertDialogHeader>
              <Input
                aria-label={`${t.Site} name confirmation`}
                value={delProjectText}
                onChange={(e) => setDelProjectText(e.target.value)}
                placeholder={project.name}
              />
              <FormError message={delProject.isError ? errorMessage(delProject.error) : null} />
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={delProjectText !== project.name || delProject.isPending}
                  onClick={(e) => {
                    e.preventDefault();
                    delProject.mutate();
                  }}
                >
                  Delete {t.site}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
}

export function ProjectTab() {
  const { project: listed, orgRole, orgId, projectsLoading } = useWorkspace();
  const canEdit = hasRole(orgRole, "admin");
  const q = useQuery({ queryKey: ["project", listed?.id], queryFn: () => projectApi.get(listed!.id), enabled: !!listed });

  if (projectsLoading) return <LoadingRows rows={8} />;
  if (!listed)
    return (
      <Card>
        <EmptyState
          title="No site or app yet"
          description="Add one to this organization to start tracking it."
          action={
            <Button asChild size="sm">
              <Link to={`/onboarding?org=${orgId ?? ""}&step=project`}>Add a site or app</Link>
            </Button>
          }
        />
      </Card>
    );
  if (q.isPending) return <LoadingRows rows={10} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const project = q.data ?? listed;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
      <SettingsForm project={project} canEdit={canEdit} />
      <div className="space-y-4">
        <TrackingKey project={project} canEdit={canEdit} />
        <InstallStep projectId={project.id} />
        <DangerZone project={project} canEdit={canEdit} />
      </div>
    </div>
  );
}
