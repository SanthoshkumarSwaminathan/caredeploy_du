import { Link, useLocation } from "wouter";
import {
  LayoutDashboard,
  Server,
  AppWindow,
  Rocket,
  Database,
  TableProperties,
  ChevronRight,
  Hexagon,
} from "lucide-react";

const navItems = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/nodes", label: "Edge Nodes", icon: Server },
  { href: "/apps", label: "Applications", icon: AppWindow },
  { href: "/deployments", label: "Deployments", icon: Rocket },
  { href: "/databases", label: "Databases", icon: Database },
  { href: "/mappings", label: "Schema Mapping", icon: TableProperties },
];

function Sidebar() {
  const [location] = useLocation();

  return (
    <aside
      data-testid="sidebar"
      className="fixed left-0 top-0 bottom-0 w-64 bg-sidebar border-r border-sidebar-border flex flex-col z-50"
    >
      <div className="p-5 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center">
          <Hexagon className="w-5 h-5 text-primary" strokeWidth={2.5} />
        </div>
        <div>
          <h1 className="font-display text-base font-semibold text-sidebar-foreground tracking-tight">
            FleetDeck
          </h1>
          <p className="text-[11px] font-mono text-sidebar-accent-foreground uppercase tracking-wider">
            Edge Manager
          </p>
        </div>
      </div>

      <nav className="flex-1 px-3 mt-4 space-y-1">
        {navItems.map((item) => {
          const isActive = location === item.href ||
            (item.href !== "/" && location.startsWith(item.href));
          const Icon = item.icon;

          return (
            <Link key={item.href} href={item.href}>
              <div
                data-testid={`nav-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                className={`
                  group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 cursor-pointer
                  ${isActive
                    ? "bg-sidebar-accent text-sidebar-foreground"
                    : "text-sidebar-accent-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                  }
                `}
              >
                <Icon
                  className={`w-[18px] h-[18px] flex-shrink-0 ${isActive ? "text-primary" : "text-sidebar-accent-foreground group-hover:text-sidebar-foreground"}`}
                  strokeWidth={isActive ? 2.2 : 1.8}
                />
                <span className="flex-1">{item.label}</span>
                {isActive && (
                  <ChevronRight className="w-4 h-4 text-sidebar-accent-foreground" />
                )}
              </div>
            </Link>
          );
        })}
      </nav>

      <div className="p-4 mx-3 mb-4 rounded-lg bg-sidebar-accent/50 border border-sidebar-border">
        <p className="text-[11px] font-mono text-sidebar-accent-foreground uppercase tracking-wider mb-1">
          System Status
        </p>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-terminal-green animate-pulse-glow" />
          <span className="text-xs text-sidebar-foreground">All systems nominal</span>
        </div>
      </div>
    </aside>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background dark">
      <Sidebar />
      <main className="ml-64 min-h-screen">
        <div className="p-8 max-w-[1400px]">
          {children}
        </div>
      </main>
    </div>
  );
}
