import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, RotateCw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { analyticsApi, projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { Project, ProjectSettings } from "@/api/types";
import { hasRole, useWorkspace } from "@/hooks/useWorkspace";
import { useScopedQuery } from "@/hooks/useScopedQuery";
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
};

function Row({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center">
      <div>
        <Label htmlFor={htmlFor} className="text-[13px]">
          {label}
        </Label>
        {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function ToggleRow({ id, label, hint, checked, onChange, disabled }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <Label htmlFor={id} className="text-[13px]">
          {label}
        </Label>
        {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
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
      <span className="text-xs text-muted-foreground">%</span>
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

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && canEdit) save.mutate();
      }}
      className="space-y-4"
    >
      {!canEdit && (
        <div className="rounded-md border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">You can view these settings; changing them requires the admin or owner role.</div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <Row label="Project name" htmlFor="ps-name">
            <Input id="ps-name" value={name} disabled={dis} onChange={(e) => (setSaved(false), setName(e.target.value))} />
          </Row>
          <Row label="Domain" htmlFor="ps-domain" hint="Primary website domain for this project.">
            <Input id="ps-domain" value={domain} disabled={dis} onChange={(e) => (setSaved(false), setDomain(e.target.value))} />
          </Row>
          <Row label="Allowed domains" hint="Events from other origins are rejected. Empty = only the primary domain policy of the API.">
            <TagInput id="ps-allowed" value={s.allowed_domains} onChange={(v) => set("allowed_domains", v)} placeholder="app.example.com, *.example.com" disabled={dis} />
          </Row>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Data capture</CardTitle>
            <CardDescription>What the tracker records automatically.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <Row label="Event sample rate" htmlFor="ps-sample" hint="Share of visitors tracked at all.">
            <PercentInput id="ps-sample" value={s.sample_rate} onChange={(v) => set("sample_rate", v)} disabled={dis} />
          </Row>
          <ToggleRow id="ps-clicks" label="Clicks, rage & dead clicks" checked={s.capture_clicks} onChange={(v) => set("capture_clicks", v)} disabled={dis} />
          <ToggleRow id="ps-scroll" label="Scroll depth" checked={s.capture_scroll} onChange={(v) => set("capture_scroll", v)} disabled={dis} />
          <ToggleRow id="ps-move" label="Mouse movement (movement heatmaps)" checked={s.capture_mousemove} onChange={(v) => set("capture_mousemove", v)} disabled={dis} />
          <ToggleRow id="ps-errors" label="JavaScript errors & failed resources" checked={s.capture_errors} onChange={(v) => set("capture_errors", v)} disabled={dis} />
          <ToggleRow id="ps-perf" label="Web vitals & page load timing" checked={s.capture_performance} onChange={(v) => set("capture_performance", v)} disabled={dis} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Session replay</CardTitle>
            <CardDescription>Recordings power replays and heatmap page snapshots.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <ToggleRow id="ps-replay" label="Record sessions" checked={s.replay_enabled} onChange={(v) => set("replay_enabled", v)} disabled={dis} />
          <Row label="Replay sample rate" htmlFor="ps-replay-rate" hint="Share of tracked sessions that are recorded.">
            <PercentInput id="ps-replay-rate" value={s.replay_sample_rate} onChange={(v) => set("replay_sample_rate", v)} disabled={dis || !s.replay_enabled} />
          </Row>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-primary" /> Privacy
            </CardTitle>
            <CardDescription>Masking happens in the visitor's browser before anything is sent.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <ToggleRow id="ps-mask-inputs" label="Mask all form inputs" hint="Typed values are replaced with asterisks in replays." checked={s.mask_all_inputs} onChange={(v) => set("mask_all_inputs", v)} disabled={dis} />
          <ToggleRow id="ps-mask-text" label="Mask all page text" hint="Strictest mode: every text node is masked in replays." checked={s.mask_all_text} onChange={(v) => set("mask_all_text", v)} disabled={dis} />
          <Row label="Mask selectors" hint="Text inside matching elements is masked.">
            <TagInput id="ps-mask-sel" value={s.mask_selectors} onChange={(v) => set("mask_selectors", v)} placeholder=".account-balance, [data-private]" disabled={dis} />
          </Row>
          <Row label="Block selectors" hint="Matching elements are not recorded at all (replaced by a placeholder).">
            <TagInput id="ps-block-sel" value={s.block_selectors} onChange={(v) => set("block_selectors", v)} placeholder="#payment-form, iframe.chat" disabled={dis} />
          </Row>
          <ToggleRow id="ps-dnt" label="Respect Do Not Track" hint="Visitors with DNT enabled are not tracked." checked={s.respect_dnt} onChange={(v) => set("respect_dnt", v)} disabled={dis} />
          <ToggleRow id="ps-consent" label="Require consent" hint="Tracking starts only after your site calls the SDK's consent API." checked={s.require_consent} onChange={(v) => set("require_consent", v)} disabled={dis} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Conversions &amp; retention</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="divide-y pt-0">
          <Row label="Conversion events" hint="Used for conversion rate on Overview and Traffic. Event definitions marked as conversions also count.">
            <TagInput
              id="ps-conv"
              value={s.conversion_events}
              onChange={(v) => set("conversion_events", v)}
              placeholder="signup, purchase"
              disabled={dis}
              suggestions={(eventsQ.data?.events ?? []).map((e) => e.event)}
            />
          </Row>
          <Row label="Data retention" htmlFor="ps-ret" hint="Events and replays older than this are deleted.">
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
              <span className="text-xs text-muted-foreground">days</span>
            </div>
          </Row>
        </CardContent>
      </Card>

      {canEdit && (
        <div className="sticky bottom-3 z-10 flex items-center justify-end gap-3 rounded-lg border bg-card/95 px-4 py-2.5 shadow-lg backdrop-blur">
          <FormError message={save.isError ? errorMessage(save.error) : null} />
          <span className="text-xs text-muted-foreground">{saved && !dirty ? "All changes saved" : dirty ? "Unsaved changes" : "No changes"}</span>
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
            <Save /> Save settings
          </Button>
        </div>
      )}
    </form>
  );
}

function TrackingKey({ project, canEdit }: { project: Project; canEdit: boolean }) {
  const qc = useQueryClient();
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
            <KeyRound className="size-4" /> Tracking key
          </CardTitle>
          <CardDescription>Public key embedded in your pages. Rotating it immediately invalidates the old one.</CardDescription>
        </div>
        {canEdit && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" loading={rotate.isPending}>
                <RotateCw /> Rotate key
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Rotate the tracking key?</AlertDialogTitle>
                <AlertDialogDescription>
                  The current key stops working immediately. Events from pages still using it will be rejected until you deploy the new snippet.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => rotate.mutate()}>Rotate key</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardHeader>
      <CardContent>
        <code className="block break-all rounded-md bg-muted px-3 py-2 font-mono text-xs">{project.public_key}</code>
        <FormError message={rotate.isError ? errorMessage(rotate.error) : null} />
        {rotate.isSuccess && <p className="mt-2 text-xs text-success">Key rotated. Update the snippet on your site.</p>}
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

  if (!canEdit) return null;
  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <div>
          <CardTitle className="text-destructive">Danger zone</CardTitle>
          <CardDescription>Irreversible data operations.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[13px] font-medium">Delete analytics data</div>
            <p className="text-xs text-muted-foreground">Erase a visitor's or user's events and replays (e.g. for a GDPR request), or all project data.</p>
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
                <DialogDescription>Deletion is scheduled and runs in the background. It can't be undone.</DialogDescription>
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
                      { value: "visitor", label: "One visitor (visitor ID)" },
                      { value: "user", label: "One user (user ID)" },
                      { value: "all", label: "All data in this project" },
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
        {delData.isSuccess && <p className="text-xs text-success">Deletion scheduled ({delData.data?.status ?? "ok"}).</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <div>
            <div className="text-[13px] font-medium">Delete project</div>
            <p className="text-xs text-muted-foreground">Removes the project, its settings, saved reports and all analytics data.</p>
          </div>
          <AlertDialog onOpenChange={() => setDelProjectText("")}>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">
                <Trash2 /> Delete project
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete “{project.name}”?</AlertDialogTitle>
                <AlertDialogDescription>Type the project name to confirm. This permanently deletes all of its data.</AlertDialogDescription>
              </AlertDialogHeader>
              <Input aria-label="Project name confirmation" value={delProjectText} onChange={(e) => setDelProjectText(e.target.value)} placeholder={project.name} />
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
                  Delete project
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
          title="No project selected"
          description="Create a project in this organization to configure tracking."
          action={
            <Button asChild size="sm">
              <Link to={`/onboarding?org=${orgId ?? ""}&step=project`}>Create project</Link>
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
