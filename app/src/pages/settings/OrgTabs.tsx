import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, CreditCard, Mail, Plus, Trash2, UserPlus } from "lucide-react";
import { authApi, orgApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { Role, Subscription } from "@/api/types";
import { useAuth } from "@/hooks/useAuth";
import { hasRole, useWorkspace } from "@/hooks/useWorkspace";
import { FormError } from "../auth/AuthLayout";
import { DataTable } from "@/components/common/DataTable";
import { ErrorState, LoadingRows } from "@/components/common/StateViews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/select";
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
import { fmtDate, fmtInt, fmtRelative, titleCase } from "@/lib/format";
import { cn } from "@/lib/utils";

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
  { value: "viewer", label: "Viewer" },
];
const ROLE_HINT: Record<Role, string> = {
  owner: "Everything, including billing and deleting the organization",
  admin: "Manage projects, settings and members",
  member: "Create reports, funnels and dashboards",
  viewer: "Read-only access",
};

function useOrg() {
  const { orgId } = useWorkspace();
  const q = useQuery({ queryKey: ["organization", orgId], queryFn: () => orgApi.get(orgId!), enabled: !!orgId });
  return { orgId, q };
}

export function TeamTab() {
  const { orgId, q } = useOrg();
  const { orgRole, me } = useWorkspace();
  const qc = useQueryClient();
  const canManage = hasRole(orgRole, "admin");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const invalidate = () => qc.invalidateQueries({ queryKey: ["organization", orgId] });

  const invite = useMutation({
    mutationFn: () => orgApi.addMember(orgId!, email.trim(), role),
    onSuccess: () => {
      setEmail("");
      void invalidate();
    },
  });
  const changeRole = useMutation({
    mutationFn: ({ userId, r }: { userId: string; r: Role }) => orgApi.updateMember(orgId!, userId, r),
    onSettled: () => void invalidate(),
  });
  const remove = useMutation({
    mutationFn: (userId: string) => orgApi.removeMember(orgId!, userId),
    onSettled: () => void invalidate(),
  });
  const revoke = useMutation({
    mutationFn: (invitationId: string) => orgApi.revokeInvitation(orgId!, invitationId),
    onSettled: () => void invalidate(),
  });

  if (!orgId) return null;
  if (q.isPending) return <LoadingRows rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const org = q.data;
  const actionError = changeRole.error ?? remove.error;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        {actionError && <FormError message={errorMessage(actionError)} />}
        <DataTable
          title={`Members of ${org.name}`}
          exportName="members"
          rows={org.members}
          rowKey={(m) => m.user_id}
          emptyTitle="No members"
          columns={[
            {
              key: "name",
              header: "Member",
              value: (m) => `${m.name} <${m.email}>`,
              cell: (m) => (
                <div>
                  <div className="text-[13px] font-medium">
                    {m.name} {m.user_id === me.user.id && <span className="text-xs font-normal text-muted-foreground">(you)</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">{m.email}</div>
                </div>
              ),
            },
            {
              key: "role",
              header: "Role",
              cell: (m) =>
                canManage ? (
                  <SimpleSelect<Role>
                    ariaLabel={`Role for ${m.email}`}
                    className="h-7 w-28 text-xs"
                    value={m.role}
                    onValueChange={(r) => changeRole.mutate({ userId: m.user_id, r })}
                    disabled={changeRole.isPending || (m.role === "owner" && orgRole !== "owner")}
                    options={ROLE_OPTIONS.filter((o) => o.value !== "owner" || orgRole === "owner")}
                  />
                ) : (
                  <Badge variant="secondary">{titleCase(m.role)}</Badge>
                ),
            },
            {
              key: "actions",
              header: "",
              sortable: false,
              value: () => "",
              cell: (m) =>
                canManage && m.user_id !== me.user.id ? (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${m.email}`}>
                        <Trash2 />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Remove {m.name || m.email}?</AlertDialogTitle>
                        <AlertDialogDescription>They lose access to every project in {org.name}.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => remove.mutate(m.user_id)}>Remove</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                ) : null,
            },
          ]}
        />
        <DataTable
          title="Pending invitations"
          description="Invitations are accepted automatically when the person registers with this email."
          exportName="invitations"
          rows={org.invitations}
          rowKey={(i) => i.id}
          emptyTitle="No pending invitations"
          emptyDescription="Invite someone who doesn't have an account yet and it will show up here."
          columns={[
            { key: "email", header: "Email", cell: (i) => <span className="inline-flex items-center gap-1.5"><Mail className="size-3.5 text-muted-foreground" />{i.email}</span> },
            { key: "role", header: "Role", cell: (i) => titleCase(i.role) },
            { key: "created_at", header: "Invited", align: "right", cell: (i) => fmtRelative(i.created_at) },
            {
              key: "actions",
              header: "",
              sortable: false,
              value: () => "",
              cell: (i) =>
                canManage ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Revoke invitation for ${i.email}`}
                    disabled={revoke.isPending}
                    onClick={() => revoke.mutate(i.id)}
                  >
                    <Trash2 />
                  </Button>
                ) : null,
            },
          ]}
        />
      </div>
      <Card className="self-start">
        <CardHeader>
          <div>
            <CardTitle>Invite a teammate</CardTitle>
            <CardDescription>Existing users are added immediately; others get an invitation.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {!canManage ? (
            <p className="text-xs text-muted-foreground">Only admins and owners can invite members.</p>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim()) invite.mutate();
              }}
            >
              <FormError message={invite.isError ? errorMessage(invite.error) : null} />
              {invite.isSuccess && (
                <p className="flex items-center gap-1.5 text-xs text-success">
                  <Check className="size-3.5" /> {invite.data?.status === "added" ? "Member added." : "Invitation created."}
                </p>
              )}
              <div className="space-y-1">
                <Label htmlFor="inv-email">Email</Label>
                <Input id="inv-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Role</Label>
                <SimpleSelect<Role> ariaLabel="Role" value={role} onValueChange={setRole} options={ROLE_OPTIONS.filter((o) => o.value !== "owner" || orgRole === "owner")} />
                <p className="text-[11px] text-muted-foreground">{ROLE_HINT[role]}</p>
              </div>
              <Button type="submit" className="w-full" loading={invite.isPending} disabled={!email.trim()}>
                <UserPlus /> Send invite
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function OrganizationTab() {
  const { organizations, orgId, setOrg } = useWorkspace();
  const { refetchMe } = useAuth();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => orgApi.create(name.trim()),
    onSuccess: async (org) => {
      setName("");
      await refetchMe();
      if (org?.id) setOrg(org.id);
    },
  });
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader>
          <CardTitle>Your organizations</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {organizations.map((o) => (
              <li key={o.id} className="flex items-center gap-3 py-2.5">
                <Building2 className="size-4 text-muted-foreground" />
                <span className="flex-1 text-[13px] font-medium">{o.name}</span>
                <Badge variant="secondary">{titleCase(o.role)}</Badge>
                {o.id === orgId ? (
                  <Badge>Current</Badge>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => setOrg(o.id)}>
                    Switch
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card className="self-start">
        <CardHeader>
          <div>
            <CardTitle>Create organization</CardTitle>
            <CardDescription>You'll be its owner. Projects and billing are per organization.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create.mutate();
            }}
          >
            <FormError message={create.isError ? errorMessage(create.error) : null} />
            <div className="space-y-1">
              <Label htmlFor="org-new">Name</Label>
              <Input id="org-new" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Inc." />
            </div>
            <Button type="submit" className="w-full" loading={create.isPending} disabled={!name.trim()}>
              <Plus /> Create organization
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export function AccountTab() {
  const { me, refetchMe } = useAuth();
  const [name, setName] = useState(me?.user.name ?? "");
  const [current, setCurrent] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const saveName = useMutation({ mutationFn: () => api_updateName(name.trim()), onSuccess: () => void refetchMe() });
  const savePw = useMutation({
    mutationFn: () => api_updatePassword(me!.user.email, current, pw),
    onSuccess: () => {
      setCurrent("");
      setPw("");
      setPw2("");
    },
  });
  const pwError = pw && pw.length < 8 ? "At least 8 characters." : pw2 && pw !== pw2 ? "Passwords don't match." : null;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Profile</CardTitle>
            <CardDescription>{me?.user.email}{me?.user.created_at ? ` · member since ${fmtDate(me.user.created_at)}` : ""}</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) saveName.mutate();
            }}
          >
            <FormError message={saveName.isError ? errorMessage(saveName.error) : null} />
            <div className="space-y-1">
              <Label htmlFor="acc-name">Name</Label>
              <Input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="flex items-center gap-3">
              <Button type="submit" loading={saveName.isPending} disabled={!name.trim() || name.trim() === me?.user.name}>
                Save name
              </Button>
              {saveName.isSuccess && <span className="text-xs text-success">Saved</span>}
            </div>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!pwError && current && pw && pw === pw2) savePw.mutate();
            }}
          >
            <FormError message={savePw.isError ? errorMessage(savePw.error) : pwError} />
            <div className="space-y-1">
              <Label htmlFor="acc-cur">Current password</Label>
              <Input id="acc-cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="acc-new">New password</Label>
              <Input id="acc-new" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="acc-new2">Confirm new password</Label>
              <Input id="acc-new2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </div>
            <div className="flex items-center gap-3">
              <Button type="submit" loading={savePw.isPending} disabled={!current || !pw || pw !== pw2 || !!pwError}>
                Update password
              </Button>
              {savePw.isSuccess && <span className="text-xs text-success">Password updated</span>}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

const api_updateName = (name: string) => authApi.updateMe({ name });
const api_updatePassword = (email: string, current: string, password: string) => authApi.changePassword(email, current, password);

const PLANS: { id: Subscription["plan"]; name: string; blurb: string; features: string[] }[] = [
  { id: "free", name: "Free", blurb: "For personal sites and trying InsightFlow.", features: ["Core analytics", "Heatmaps", "Session replay (sampled)"] },
  { id: "pro", name: "Pro", blurb: "For growing products that need deeper analysis.", features: ["Everything in Free", "Higher event quota", "Funnels, retention & journeys", "AI insights"] },
  { id: "business", name: "Business", blurb: "For teams with compliance and scale needs.", features: ["Everything in Pro", "Highest event quota", "Longer data retention", "Priority support"] },
];

export function BillingTab() {
  const { q } = useOrg();
  const { orgRole } = useWorkspace();
  if (q.isPending) return <LoadingRows rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const sub = q.data.subscription;
  if (!sub) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-[13px] text-muted-foreground">No subscription information is available for this organization.</CardContent>
      </Card>
    );
  }
  const quota = sub.monthly_event_quota;
  const used = sub.events_this_month ?? 0;
  const pct = quota ? Math.min(100, (used / quota) * 100) : 0;
  const providerMissing = sub.billing_provider === null || sub.billing_provider === undefined;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="size-4" /> Current plan: {titleCase(sub.plan)}
            </CardTitle>
            <CardDescription>
              Status: {titleCase(sub.status)}
              {sub.current_period_end ? ` · current period ends ${fmtDate(sub.current_period_end)}` : ""}
            </CardDescription>
          </div>
          <Badge variant={sub.status === "active" ? "success" : "secondary"}>{titleCase(sub.status)}</Badge>
        </CardHeader>
        <CardContent>
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-muted-foreground">Events this month</span>
            <span className="font-medium tabular">
              {fmtInt(used)} {quota ? `/ ${fmtInt(quota)}` : "(no quota)"}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", pct > 90 ? "bg-destructive" : pct > 75 ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
          </div>
        </CardContent>
      </Card>

      {providerMissing && (
        <div className="rounded-md border border-dashed px-4 py-3 text-[13px]">
          <div className="font-medium">Billing provider not configured</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            This InsightFlow instance has no payment provider connected, so plans can't be changed from the dashboard. Plan changes must be made by the instance operator.
          </p>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        {PLANS.map((p) => {
          const current = p.id === sub.plan;
          return (
            <Card key={p.id} className={cn("flex flex-col p-4", current && "border-primary ring-1 ring-primary/30")}>
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-semibold">{p.name}</span>
                {current && <Badge>Current</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{p.blurb}</p>
              <ul className="mt-3 flex-1 space-y-1.5 text-xs">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-1.5">
                    <Check className="mt-0.5 size-3.5 text-primary" /> {f}
                  </li>
                ))}
              </ul>
              <Button className="mt-4" variant={current ? "secondary" : "outline"} disabled title={providerMissing ? "Billing provider not configured" : "Checkout isn't available in this API version"}>
                {current ? "Current plan" : providerMissing ? "Billing provider not configured" : "Checkout unavailable"}
              </Button>
            </Card>
          );
        })}
      </div>
      {!providerMissing && (
        <p className="text-xs text-muted-foreground">
          Billing is handled by {titleCase(sub.billing_provider ?? "")}. The API does not expose a checkout or portal endpoint, so changes can't be started from here.
        </p>
      )}
      {!hasRole(orgRole, "owner") && <p className="text-xs text-muted-foreground">Only organization owners manage billing.</p>}
    </div>
  );
}
