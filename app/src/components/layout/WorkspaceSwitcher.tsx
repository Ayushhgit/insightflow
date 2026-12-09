import { useNavigate } from "react-router-dom";
import { Building2, ChevronDown, FolderKanban, Plus } from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";

export function OrgSelector() {
  const { organizations, orgId, setOrg, href } = useWorkspace();
  const navigate = useNavigate();
  const current = organizations.find((o) => o.id === orgId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-44 gap-1.5 px-2" aria-label="Select organization">
          <Building2 className="text-muted-foreground" />
          <span className="truncate">{current?.name ?? "No organization"}</span>
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Organizations</DropdownMenuLabel>
        {organizations.map((o) => (
          <DropdownMenuCheckItem key={o.id} checked={o.id === orgId} onSelect={() => setOrg(o.id)}>
            <span className="flex-1 truncate">{o.name}</span>
            <span className="text-[11px] text-muted-foreground">{o.role}</span>
          </DropdownMenuCheckItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate(href("/settings", { tab: "organization" }))}>
          <Plus /> New organization
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ProjectSelector() {
  const { projects, project, setProject, projectsLoading, orgId } = useWorkspace();
  const navigate = useNavigate();
  if (projectsLoading) return <Skeleton className="h-7 w-32" />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-52 gap-1.5 px-2" aria-label="Select project">
          <FolderKanban className="text-muted-foreground" />
          <span className="truncate">{project?.name ?? "No project"}</span>
          {project?.domain && <span className="hidden truncate text-xs font-normal text-muted-foreground md:inline">{project.domain}</span>}
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Projects</DropdownMenuLabel>
        {projects.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">No projects yet</div>}
        {projects.map((p) => (
          <DropdownMenuCheckItem key={p.id} checked={p.id === project?.id} onSelect={() => setProject(p.id)}>
            <span className="flex-1 truncate">{p.name}</span>
            <span className="max-w-28 truncate text-[11px] text-muted-foreground">{p.domain}</span>
          </DropdownMenuCheckItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate(`/onboarding?org=${orgId ?? ""}&step=project`)}>
          <Plus /> New project
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
