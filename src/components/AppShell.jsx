import { AuthBrand } from "./auth/AuthBrand";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import {
  BarChart3,
  Boxes,
  CalendarClock,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  FileText,
  LayoutDashboard,
  Menu,
  PackagePlus,
  Settings,
  ShoppingCart,
  Truck,
  Users,
} from "lucide-react";
import { can, canOpen } from "../services/permissions";
import { AccountMenu } from "./app/AccountMenu";
import { useCurrentUser } from "./auth/Protected";
import { GlobalSearch } from "./app/GlobalSearch";
import { InventoryNotifications } from "./app/InventoryNotifications";
const links = [
  ["/dashboard", LayoutDashboard, "Dashboard"],
  ["/stock", Boxes, "Stock Management"],
  ["/expiry", CalendarClock, "Expiry Alerts"],
  ["/sales", ShoppingCart, "Sales & Invoicing"],
  ["/orders", PackagePlus, "Order Management"],
  ["/reports", BarChart3, "Reports"],
  ["/suppliers", Truck, "Suppliers"],
  ["/users", Users, "Users"],
  ["/settings", Settings, "Settings"],
];
export function PageHeading({ title, description, action }) {
  const { pathname } = useLocation();
  const parent = links.find(([path]) => pathname.startsWith(`${path}/`));
  return (
    <>
      {pathname !== "/dashboard" && (
        <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
          <ol className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <li>
              <Link className="workspace-link" to="/dashboard">
                Dashboard
              </Link>
            </li>
            {parent && (
              <li className="flex gap-2">
                <span aria-hidden="true">/</span>
                <Link className="workspace-link" to={parent[0]}>
                  {parent[2]}
                </Link>
              </li>
            )}
            <li className="flex min-w-0 gap-2">
              <span aria-hidden="true">/</span>
              <span className="break-words" aria-current="page">
                {title}
              </span>
            </li>
          </ol>
        </nav>
      )}
      <header className="page-heading">
        <div className="min-w-0">
          <h1>{title}</h1>
          {description && (
            <p className="mt-1 text-sm text-slate-600">{description}</p>
          )}
        </div>
        {action && <div className="page-actions">{action}</div>}
      </header>
    </>
  );
}
export function StatCard({
  icon: Icon,
  title,
  value,
  note,
  to,
  onClick,
  tone = "text-brand-600 bg-brand-50",
}) {
  const Card = to ? Link : "article";
  return (
    <Card to={to} onClick={onClick} className="card metric-card">
      <span className={`metric-icon ${tone}`}>
        <Icon size={17} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="metric-label">{title}</p>
        <strong className="metric-value">{value}</strong>
        {note && <small className="block text-xs text-slate-500">{note}</small>}
      </div>
      {to && (
        <ChevronRight
          size={15}
          className="ml-auto hidden shrink-0 text-brand-600 sm:block"
          aria-hidden="true"
        />
      )}
    </Card>
  );
}
export function EmptyState({ icon: Icon = FileText, title, message }) {
  return (
    <section className="card flex min-h-48 flex-col items-center justify-center p-8 text-center">
      <span className="mb-4 rounded bg-brand-50 p-3 text-brand-600">
        <Icon size={24} aria-hidden="true" />
      </span>
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 max-w-md text-slate-500">{message}</p>
    </section>
  );
}
export function AppShell({ children }) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => sessionStorage.getItem("pharmaSenseSidebar") === "collapsed",
  );
  const menuButton = useRef(null);
  function closeMenu() {
    setOpen(false);
    requestAnimationFrame(() => menuButton.current?.focus());
  }
  useEffect(() => {
    const desktop = window.matchMedia?.("(min-width: 768px)");
    const closeOnDesktop = (event) => {
      if (event.matches) setOpen(false);
    };
    desktop?.addEventListener("change", closeOnDesktop);
    return () => desktop?.removeEventListener("change", closeOnDesktop);
  }, []);
  const firstNav = useRef(null);
  useEffect(() => {
    if (!open) return;
    const focusFrame = requestAnimationFrame(() => firstNav.current?.focus());
    const escape = (event) => {
      if (event.key === "Escape") {
        closeMenu();
      }
    };
    window.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);
  useEffect(() => {
    try {
      document.body.classList.toggle(
        "compact-tables",
        Boolean(
          JSON.parse(localStorage.getItem("pharmaSensePreferences") || "{}")
            .compact,
        ),
      );
    } catch {
      document.body.classList.remove("compact-tables");
    }
  }, []);
  const currentUser = useCurrentUser();
  const searchMedicines = can(currentUser, "inventory.view");
  const searchInvoices = can(currentUser, "sales.view");
  function navigationLink([to, Icon, label], index) {
    return (
      <NavLink
        key={to}
        ref={index === 0 ? firstNav : undefined}
        to={to}
        onClick={() => setOpen(false)}
        className="workspace-nav-item"
        title={collapsed ? label : undefined}
      >
        <Icon size={18} aria-hidden="true" />
        <span className="workspace-nav-label">{label}</span>
      </NavLink>
    );
  }
  function toggleSidebar() {
    sessionStorage.setItem(
      "pharmaSenseSidebar",
      collapsed ? "expanded" : "collapsed",
    );
    setCollapsed(!collapsed);
  }
  const SidebarToggle = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className="workspace">
      <aside
        id="main-navigation"
        aria-label="Main navigation"
        className="workspace-sidebar"
        data-open={open}
        data-collapsed={collapsed}
      >
        <div className="workspace-brand">
          <Link to="/dashboard" onClick={() => setOpen(false)}>
            <AuthBrand compact subtitle />
          </Link>
          <button
            type="button"
            className="icon-button md:hidden"
            onClick={closeMenu}
            aria-label="Close menu"
          >
            <X size={17} />
          </button>
        </div>
        <nav aria-label="Workspace pages" className="workspace-navigation">
          {navigationLink(links[0], 0)}
          {links
            .slice(1, -1)
            .filter(([path]) => canOpen(currentUser, path.slice(1)))
            .map((entry) => navigationLink(entry))}
        </nav>
        <div className="workspace-sidebar-footer">
          {navigationLink(links.at(-1))}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="icon-button ml-auto mt-1 hidden md:flex"
          >
            <SidebarToggle size={15} />
          </button>
        </div>
      </aside>
      {open && (
        <div
          onClick={closeMenu}
          aria-hidden="true"
          className="fixed inset-0 z-20 bg-black/45 md:hidden"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col" inert={open || undefined}>
        <header className="workspace-header">
          <button
            type="button"
            ref={menuButton}
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-controls="main-navigation"
            aria-expanded={open}
            className="icon-button md:hidden"
          >
            <Menu size={18} />
          </button>
          {currentUser?.storeName && (
            <span
              className="max-w-36 truncate text-sm font-semibold text-slate-700 sm:max-w-52"
              title={currentUser.storeName}
            >
              {currentUser.storeName}
            </span>
          )}
          {(searchMedicines || searchInvoices) && (
            <GlobalSearch scope={`${searchMedicines}:${searchInvoices}`} />
          )}
          {!searchMedicines && !searchInvoices && <div className="flex-1" />}
          {searchMedicines && <InventoryNotifications />}
          <AccountMenu user={currentUser} />
        </header>
        <main className="workspace-content">{children}</main>
      </div>
    </div>
  );
}
