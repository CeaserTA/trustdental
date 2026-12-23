import * as React from "react";
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Calendar,
  ClipboardList,
  ChevronDown,
  KeyRound,
  LayoutDashboard,
  Globe,
  LogOut,
  type LucideIcon,
  Menu,
  MessageSquare,
  Receipt,
  Settings,
  User as UserIcon,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { patientsApi } from "@/api";
import { bookingRequestsEnabled, bookingRequestsApi, newBookingCountKey } from "@/api/booking-requests";
import { websiteAdminEnabled, websiteSections } from "@/api/website-admin";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/context/auth-context";
import { can, ROLE_LABELS, type PermissionAction } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { SearchInput } from "@/components/ui/search-input";
import { ChangePasswordModal } from "@/components/auth/change-password-modal";
import { SessionTimeoutWarning } from "@/components/auth/session-timeout-warning";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  permission?: PermissionAction;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", to: "/", icon: LayoutDashboard },
  { label: "Patients", to: "/patients", icon: Users, permission: "patients.view" },
  { label: "Appointments", to: "/appointments", icon: Calendar, permission: "appointments.view" },
  { label: "Booking requests", to: "/booking-requests", icon: ClipboardList, permission: "booking_requests.view" },
  { label: "Billing", to: "/billing", icon: Receipt, permission: "billing.view" },
  { label: "Reports", to: "/reports", icon: BarChart3, permission: "reports.view" },
  { label: "SMS", to: "/sms", icon: MessageSquare, permission: "sms.view_logs" },
  { label: "Users", to: "/users", icon: UserCog, permission: "users.manage" },
  { label: "Website", to: "/website", icon: Globe, permission: "website.manage" },
  { label: "Settings", to: "/settings", icon: Settings, permission: "settings.manage" },
];

const ROUTE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/patients": "Patients",
  "/patients/new": "Register patient",
  "/appointments": "Appointments",
  "/appointments/new": "Book appointment",
  "/booking-requests": "Booking requests",
  "/website": "Website",
  "/billing": "Billing",
  "/reports": "Reports",
  "/sms": "SMS",
  "/users": "Users",
  "/settings": "Settings",
};

export function AppShell() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = React.useState(false);
  const [globalSearch, setGlobalSearch] = React.useState("");
  const [searchFocused, setSearchFocused] = React.useState(false);

  const visibleNavItems = React.useMemo(
    () =>
      NAV_ITEMS.filter((item) => {
        if (item.to === "/booking-requests" && !bookingRequestsEnabled()) return false;
        if (item.to === "/website" && !websiteAdminEnabled()) return false;
        if (!item.permission) return true;
        return can(user?.role, item.permission);
      }),
    [user?.role]
  );

  const websiteSection = websiteSections.find(([key]) => location.pathname === `/website/${key}`);
  let pageTitle = ROUTE_TITLES[location.pathname] ?? "Trust Dental";
  if (websiteSection) {
    pageTitle = `Website · ${websiteSection[1]}`;
  } else if (matchPath("/patients/:id/visits/:visitId/prescription/add", location.pathname)) {
    pageTitle = "Add prescription";
  } else if (matchPath("/patients/:id/visits/new", location.pathname)) {
    pageTitle = "Record clinical visit";
  } else if (matchPath("/patients/:id/visits/:visitId", location.pathname)) {
    pageTitle = "Clinical visit";
  } else if (matchPath("/visits/:visitId/billing", location.pathname)) {
    pageTitle = "Visit billing";
  } else if (matchPath("/patients/:id", location.pathname) && !ROUTE_TITLES[location.pathname]) {
    pageTitle = "Patient record";
  } else if (location.pathname.startsWith("/billing/invoices/")) {
    pageTitle = "Billing";
  }

  const newRequests = useQuery({
    queryKey: newBookingCountKey,
    queryFn: () => bookingRequestsApi.list({ status: "new", per_page: 1 }),
    enabled: bookingRequestsEnabled() && can(user?.role, "booking_requests.view"),
  });
  const bookingCount = newRequests.data?.counts.new ?? 0;

  const searchQuery = useQuery({
    queryKey: ["patients", "global-search", globalSearch],
    queryFn: () => patientsApi.list({ search: globalSearch, per_page: 5 }),
    enabled: Boolean(user && globalSearch.trim().length >= 2),
  });

  const handleSignOut = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-border border-t-2 border-t-[#B42329] px-lg">
        <div className="flex items-center gap-md">
          <img
            src="/logo.png"
            alt="Trust Dental"
            className="h-11 w-11 shrink-0 rounded-full object-contain"
          />
          <div className="flex flex-col">
            <span className="font-title text-body-semibold leading-tight text-text-primary">
              Trust Dental
            </span>
            <span className="font-caption text-caption text-text-secondary">You Smile, We Care</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="inline-flex h-8 w-8 items-center justify-center rounded border border-border text-text-secondary hover:bg-surface-subtle hover:text-text-primary lg:hidden"
        >
          <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <nav aria-label="Primary navigation" className="flex min-h-0 flex-1 flex-col gap-xs overflow-y-auto p-md">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <React.Fragment key={item.to}>
            <NavLink
              to={item.to}
              end={item.to === "/"}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                cn(
                  "flex min-h-10 shrink-0 items-center gap-md rounded px-md font-body text-body-medium transition-colors duration-state-change ease-state-change",
                  item.to === "/booking-requests" && bookingCount > 0 && "gap-sm px-sm",
                  isActive
                    ? "border border-primary-tint-border bg-primary-tint text-primary-tint-text"
                    : "border border-transparent text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{item.label}</span>
              {item.to === "/booking-requests" && bookingCount > 0 && (
                <Badge variant="primary" className="ml-auto" aria-label={`${bookingCount} new booking requests`}>{bookingCount}</Badge>
              )}
            </NavLink>
            {item.to === "/website" && websiteSection && <div className="ml-lg flex flex-col gap-xs border-l border-border pl-sm">
              {websiteSections.map(([key, title]) => (
                <NavLink key={key} to={`/website/${key}`} onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) => cn("rounded px-sm py-sm font-body text-caption text-text-secondary hover:bg-surface-subtle",
                    isActive && "bg-primary-tint font-semibold text-primary-tint-text")}>{title}</NavLink>
              ))}
            </div>}
            </React.Fragment>
          );
        })}
      </nav>

      <div className="border-t border-border p-md">
        <div className="rounded border border-border bg-background px-md py-sm">
          <p className="font-label text-label-sm text-text-primary">Mbarara, Uganda</p>
          <p className="font-caption text-caption text-text-secondary">Mon–Sat · 08:00–17:00</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-text-primary">
      {/* Desktop fixed 240px sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-border bg-surface lg:flex lg:flex-col print:hidden">
        {sidebarContent}
      </aside>

      {/* Tablet / Mobile slide-over drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-text-primary/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-60 max-w-[80vw] flex-col border-r border-border bg-surface">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar (64px) */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-lg border-b border-border bg-surface px-lg lg:px-xl print:hidden">
          <div className="flex min-w-0 items-center gap-md">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 items-center gap-xs rounded border border-border bg-surface px-md font-label text-label-lg text-text-primary hover:bg-surface-subtle lg:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Menu</span>
            </button>
            <h1 className="truncate font-title text-page-title text-text-primary">{pageTitle}</h1>
          </div>

          <div className="flex shrink-0 items-center gap-lg">
            {/* Global patient search */}
            <div className="relative hidden md:block md:w-72">
              <SearchInput
                value={globalSearch}
                onChange={setGlobalSearch}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                label="Search patients"
                placeholder="Search name, phone or TD-..."
              />
              {searchFocused && globalSearch.trim().length >= 2 ? (
                <div className="absolute left-0 right-0 top-[44px] z-40 rounded border border-border bg-surface p-xs shadow-xs">
                  {searchQuery.isLoading ? (
                    <p className="px-md py-sm font-caption text-caption text-text-muted">
                      Searching patients...
                    </p>
                  ) : searchQuery.data && searchQuery.data.data.length > 0 ? (
                    <ul className="flex flex-col">
                      {searchQuery.data.data.map((patient) => (
                        <li key={patient.id}>
                          <button
                            type="button"
                            onMouseDown={() => {
                              setGlobalSearch("");
                              navigate(`/patients/${patient.id}`);
                            }}
                            className="flex w-full items-center justify-between gap-sm rounded-sm px-md py-sm text-left hover:bg-surface-subtle"
                          >
                            <span className="truncate font-body text-body-medium text-text-primary">
                              {patient.full_name}
                            </span>
                            <span className="shrink-0 font-caption text-caption tabular-nums text-text-secondary">
                              {patient.patient_number}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-md py-sm font-caption text-caption text-text-muted">
                      No matching patients found.
                    </p>
                  )}
                </div>
              ) : null}
            </div>

            {/* User menu */}
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-10 items-center gap-sm rounded border border-border bg-surface px-md text-text-primary transition-colors duration-state-change ease-state-change hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <UserIcon
                      className="h-4 w-4 shrink-0 text-text-secondary"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="font-label text-label-lg">{user.name}</span>
                    <span className="hidden font-caption text-caption text-text-secondary xl:inline">
                      · {ROLE_LABELS[user.role]}
                    </span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-text-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>
                    <div className="flex flex-col">
                      <span className="font-body text-body-medium text-text-primary">
                        {user.name}
                      </span>
                      <span className="font-caption text-caption text-text-secondary">
                        {ROLE_LABELS[user.role]} · {user.email}
                      </span>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setChangePasswordOpen(true)}>
                    <KeyRound className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
                    <span>Change password</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={handleSignOut}>
                    <LogOut className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
                    <span>Sign out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </header>

        {/* Main content area */}
        <main className="flex flex-1 flex-col gap-xl p-lg lg:p-xl">
          <Outlet />
        </main>
      </div>

      <ChangePasswordModal open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />
      <SessionTimeoutWarning />
    </div>
  );
}
