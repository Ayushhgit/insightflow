import { NavLink } from "react-router-dom";
import { ChevronsLeft, ChevronsRight, LogOut, Moon, Sun, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NAV } from "./nav";
import { Logo } from "./Logo";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

function UserMenu({ compact }: { compact: boolean }) {
  const { me } = useWorkspace();
  const { logout } = useAuth();
  const { theme, toggle } = useTheme();
  const name = me.user.name || me.user.email;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className={cn(
            "flex min-w-0 cursor-pointer items-center gap-2.5 rounded-md text-left transition-colors hover:bg-muted",
            compact ? "size-9 justify-center" : "flex-1 px-2 py-1.5",
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[12px] font-semibold">
            {name.slice(0, 1).toUpperCase()}
          </span>
          {!compact && <span className="truncate text-[13.5px] font-medium">{name}</span>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-60">
        <DropdownMenuLabel className="truncate">{me.user.email}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={toggle}>
          {theme === "dark" ? <Sun /> : <Moon />} {theme === "dark" ? "Light theme" : "Dark theme"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Sidebar({
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const { href, project } = useWorkspace();
  const isApp = project?.kind === "app";

  const content = (isMobile: boolean) => {
    const compact = collapsed && !isMobile;
    let lastGroup: string | undefined;
    return (
      <div className="flex h-full flex-col">
        <div className={cn("flex h-14 shrink-0 items-center px-4", compact ? "justify-center px-0" : "justify-between")}>
          <Logo compact={compact} />
          {isMobile && (
            <Button variant="ghost" size="icon-sm" onClick={onCloseMobile} aria-label="Close navigation">
              <X />
            </Button>
          )}
        </div>
        <div className={cn("px-2 pb-2", compact && "flex justify-center")}>
          <WorkspaceSwitcher compact={compact} />
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label="Main">
          {NAV.map(({ app, ...item }) => {
            if (isApp && app) item.label = app;
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            const link = (
              <NavLink
                to={href(item.to)}
                onClick={isMobile ? onCloseMobile : undefined}
                className={({ isActive }) =>
                  cn(
                    "flex h-9 items-center gap-3 rounded-md px-2.5 text-[14px] text-foreground/80 transition-colors hover:bg-muted hover:text-foreground",
                    isActive && "bg-accent font-medium text-accent-foreground hover:bg-accent hover:text-accent-foreground",
                    compact && "justify-center px-0",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon className={cn("size-[18px] shrink-0 text-muted-foreground", isActive && "text-primary")} strokeWidth={1.75} />
                    {!compact && <span className="truncate">{item.label}</span>}
                  </>
                )}
              </NavLink>
            );
            return (
              <div key={item.to}>
                {showGroup && item.group && !compact && (
                  <div className="mb-1 mt-5 px-2.5 text-[12.5px] font-medium text-muted-foreground">{item.group}</div>
                )}
                {showGroup && item.group && compact && <div className="mx-3 my-3 h-px bg-border" />}
                {compact ? <Tip content={item.label}>{link}</Tip> : link}
              </div>
            );
          })}
        </nav>
        <div className={cn("flex items-center gap-1 border-t px-2 py-2", compact && "flex-col")}>
          <UserMenu compact={compact} />
          {!isMobile && (
            <Tip content={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onToggleCollapsed}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                className="text-muted-foreground"
              >
                {collapsed ? <ChevronsRight /> : <ChevronsLeft />}
              </Button>
            </Tip>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 border-r bg-sidebar transition-[width] duration-200 lg:block",
          collapsed ? "w-16" : "w-60",
        )}
      >
        {content(false)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/40" onClick={onCloseMobile} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r bg-sidebar shadow-xl animate-in">{content(true)}</aside>
        </div>
      )}
    </>
  );
}
