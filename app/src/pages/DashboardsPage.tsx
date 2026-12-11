import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutDashboard, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { Dashboard } from "@/api/types";
import { hasRole, useProject, useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FormError } from "./auth/AuthLayout";
import { fmtRelative } from "@/lib/format";

export function NameDialog({
  open,
  onOpenChange,
  title,
  description,
  initial,
  submitLabel,
  onSubmit,
  pending,
  error,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
  pending: boolean;
  error: unknown;
}) {
  const [name, setName] = useState(initial);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setName(initial);
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onSubmit(name.trim());
          }}
        >
          <FormError message={error ? errorMessage(error) : null} />
          <div className="space-y-1.5">
            <Label htmlFor="name-dialog-input">Name</Label>
            <Input id="name-dialog-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending} disabled={!name.trim()}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function DashboardsPage() {
  const project = useProject();
  const { href, orgRole } = useWorkspace();
  const canEdit = hasRole(orgRole, "member");
  const qc = useQueryClient();
  const key = ["dashboards", project.id];
  const q = useQuery({ queryKey: key, queryFn: () => projectApi.dashboards(project.id) });
  const [createOpen, setCreateOpen] = useState(false);
  const [renaming, setRenaming] = useState<Dashboard | null>(null);
  const [deleting, setDeleting] = useState<Dashboard | null>(null);

  const create = useMutation({
    mutationFn: (name: string) => projectApi.createDashboard(project.id, { name, widgets: [] }),
    onSuccess: () => {
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const rename = useMutation({
    mutationFn: ({ d, name }: { d: Dashboard; name: string }) => projectApi.updateDashboard(project.id, d.id, { name, widgets: d.widgets ?? [] }),
    onSuccess: () => {
      setRenaming(null);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const remove = useMutation({
    mutationFn: (d: Dashboard) => projectApi.deleteDashboard(project.id, d.id),
    onSuccess: () => {
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: key });
    },
  });

  return (
    <div>
      <PageHeader
        title="Dashboards"
        description="Your own pages of the numbers and charts you check most."
        scope="none"
        actions={
          canEdit && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus /> New dashboard
            </Button>
          )
        }
      />
      {q.isPending ? (
        <Card className="p-4">
          <LoadingRows rows={4} />
        </Card>
      ) : q.isError ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : (q.data ?? []).length === 0 ? (
        <Card>
          <EmptyState
            icon={<LayoutDashboard />}
            title="No dashboards yet"
            description="Make one for each question you ask often, like “How did the launch go?” or “Is checkout healthy?”"
            action={
              canEdit && (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus /> New dashboard
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(q.data ?? []).map((d) => (
            <Card key={d.id} className="group relative transition-colors hover:border-primary/50">
              <Link to={href(`/dashboards/${d.id}`)} className="block px-5 py-4 pr-12">
                <div className="flex items-center gap-2.5">
                  <LayoutDashboard className="size-[18px] shrink-0 text-primary" strokeWidth={1.75} />
                  <span className="truncate text-[15px] font-semibold">{d.name}</span>
                </div>
                <div className="mt-1 text-[13px] text-muted-foreground">
                  {(d.widgets ?? []).length} {(d.widgets ?? []).length === 1 ? "widget" : "widgets"}
                  {d.updated_at || d.created_at ? `, updated ${fmtRelative(d.updated_at ?? d.created_at)}` : ""}
                </div>
              </Link>
              {canEdit && (
                <div className="absolute right-3 top-3">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${d.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setRenaming(d)}>
                        <Pencil /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setDeleting(d)} className="text-destructive">
                        <Trash2 /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <NameDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="New dashboard"
        initial=""
        submitLabel="Create"
        onSubmit={(n) => create.mutate(n)}
        pending={create.isPending}
        error={create.error}
      />
      <NameDialog
        open={!!renaming}
        onOpenChange={(o) => !o && setRenaming(null)}
        title="Rename dashboard"
        initial={renaming?.name ?? ""}
        submitLabel="Save"
        onSubmit={(n) => renaming && rename.mutate({ d: renaming, name: n })}
        pending={rename.isPending}
        error={rename.error}
      />
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>The dashboard and its widgets are removed. Your analytics data stays as it is.</AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && <FormError message={errorMessage(remove.error)} />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleting) remove.mutate(deleting);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
