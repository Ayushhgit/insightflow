import { useNavigate } from "react-router-dom";
import { Check, ChevronsUpDown, Globe, Plus, Smartphone } from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function initials(name: string | undefined) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** One switcher for organization and site or app: that is what people think in, the organization is context. */
export function WorkspaceSwitcher({ compact }: { compact?: boolean }) {
  const { organizations, orgId, setOrg, projects, project, setProject, projectsLoading, href } = useWorkspace();
  const navigate = useNavigate();
  const org = organizations.find((o) => o.id === orgId);
  if (projectsLoading) return <Skeleton className={compact ? "size-9" : "h-12 w-full"} />;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Switch site, app or organization"
          className={cn(
            "flex w-full cursor-pointer items-center gap-2.5 rounded-md text-left transition-colors hover:bg-muted",
            compact ? "size-9 justify-center" : "px-2 py-1.5",
          )}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-foreground text-[12px] font-semibold text-background">
            {initials(project?.name ?? org?.name)}
          </span>
          {!compact && (
            <>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[14px] font-semibold">{project?.name ?? "Nothing tracked yet"}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{project?.domain || org?.name}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Sites and apps in {org?.name ?? "this organization"}</DropdownMenuLabel>
        {projects.length === 0 && <div className="px-2 py-1.5 text-[13px] text-muted-foreground">None yet</div>}
        {projects.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => setProject(p.id)}>
            {p.kind === "app" ? <Smartphone className="text-muted-foreground" aria-label="App" /> : <Globe className="text-muted-foreground" aria-label="Website" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{p.name}</span>
              {p.domain && <span className="block truncate text-[12px] text-muted-foreground">{p.domain}</span>}
            </span>
            {p.id === project?.id && <Check className="text-primary" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => navigate(`/onboarding?org=${orgId ?? ""}&step=project`)}>
          <Plus /> Add a site or app
        </DropdownMenuItem>
        {organizations.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Organizations</DropdownMenuLabel>
            {organizations.map((o) => (
              <DropdownMenuItem key={o.id} onSelect={() => setOrg(o.id)}>
                <span className="flex-1 truncate">{o.name}</span>
                {o.id === orgId ? <Check className="text-primary" /> : <span className="text-[12px] text-muted-foreground">{o.role}</span>}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => navigate(href("/settings", { tab: "organization" }))}>
              <Plus /> New organization
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
