import { NavLink } from "react-router-dom";
import { ChevronsLeft, ChevronsRight, LogOut, Moon, Sun, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { NAV } from "./nav";
import { Logo } from "./Logo";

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
  const { href, me } = useWorkspace();
  const { logout } = useAuth();
  const { theme, toggle } = useTheme();
  let lastGroup: string | undefined;

  const content = (isMobile: boolean) => {
    const compact = collapsed && !isMobile;
    lastGroup = undefined;
    return (
      <div className="flex h-full flex-col">
        <div className={cn("flex h-13 items-center border-b px-3", compact ? "justify-center" : "justify-between")}>
          <Logo compact={compact} />
          {isMobile && (
            <Button variant="ghost" size="icon-sm" onClick={onCloseMobile} aria-label="Close navigation">
              <X />
            </Button>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
          {NAV.map((item) => {
            const showGroup = item.group && item.group !== lastGroup;
            lastGroup = item.group;
            const link = (
              <NavLink
                to={href(item.to)}
                onClick={isMobile ? onCloseMobile : undefined}
                className={({ isActive }) =>
                  cn(
                    "group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                    isActive && "bg-card text-foreground shadow-[0_0_0_1px_var(--border)]",
                    compact && "justify-center px-0",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon className={cn("size-4 shrink-0", isActive && "text-primary")} />
                    {!compact && <span className="truncate">{item.label}</span>}
                  </>
                )}
              </NavLink>
            );
            return (
              <div key={item.to}>
                {showGroup && !compact && (
                  <div className="mb-1 mt-4 px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                    {item.group}
                  </div>
                )}
                {showGroup && compact && <div className="mx-2 my-2 h-px bg-border" />}
                {compact ? <Tip content={item.label}>{link}</Tip> : link}
              </div>
            );
          })}
        </nav>
        <div className={cn("border-t p-2", compact && "flex flex-col items-center gap-1")}>
          {!compact && (
            <div className="mb-1 truncate px-2 pt-1 text-xs">
              <div className="truncate font-medium">{me.user.name}</div>
              <div className="truncate text-muted-foreground">{me.user.email}</div>
            </div>
          )}
          <div className={cn("flex items-center gap-1", compact && "flex-col")}>
            <Tip content={theme === "dark" ? "Light theme" : "Dark theme"}>
              <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label="Toggle theme">
                {theme === "dark" ? <Sun /> : <Moon />}
              </Button>
            </Tip>
            <Tip content="Sign out">
              <Button variant="ghost" size="icon-sm" onClick={() => void logout()} aria-label="Sign out">
                <LogOut />
              </Button>
            </Tip>
            {!isMobile && (
              <Tip content={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onToggleCollapsed}
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  className={cn(!compact && "ml-auto")}
                >
                  {collapsed ? <ChevronsRight /> : <ChevronsLeft />}
                </Button>
              </Tip>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 border-r bg-sidebar transition-[width] duration-200 lg:block",
          collapsed ? "w-14" : "w-56",
        )}
      >
        {content(false)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/40" onClick={onCloseMobile} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r bg-sidebar shadow-xl animate-in">{content(true)}</aside>
        </div>
      )}
    </>
  );
}
