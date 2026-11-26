import logo from "../../assets/images/core/logo_pharma_sense.png";
import { useEffect, useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Boxes,
  CalendarClock,
  ChevronRight,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PackagePlus,
  Settings,
  ShoppingCart,
  Truck,
  Users,
} from "lucide-react";
import { identity, logout } from "../services/auth";
import { useCurrentUser } from "./auth/Protected";
import { can, canOpen } from "../services/permissions";
import { GlobalSearch } from "./app/GlobalSearch";
const links = [
  ["/dashboard", LayoutDashboard, "Dashboard"],
  ["/stock", Boxes, "Stock Management"],
  ["/expiry", CalendarClock, "Expiry Alerts"],
  ["/sales", ShoppingCart, "Sales & Invoicing"],
  ["/orders", PackagePlus, "Order Management"],
  ["/reports", BarChart3, "Reports"],
  ["/suppliers", Truck, "Suppliers"],
  ["/settings", Settings, "Settings"],
  ["/users", Users, "Users"],
];
export function PageHeading({
  icon: Icon = Boxes,
  title,
  description,
  action,
}) {
  return (
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
      <div className="flex items-center gap-3">
        <span className="rounded-xl bg-brand-50 p-3 text-brand-600">
          <Icon size={24} />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}
export function StatCard({
  icon: Icon,
  title,
  value,
  note,
  tone = "text-brand-600 bg-brand-50",
}) {
  return (
    <article className="card p-5">
      <div className="mb-4 flex items-start justify-between">
        <span className={`rounded-xl p-2.5 ${tone}`}>
          <Icon size={20} />
        </span>
      </div>
      <p className="text-sm text-slate-500">{title}</p>
      <strong className="mt-1 block text-2xl">{value}</strong>
      <small className="mt-1 block text-slate-400">{note}</small>
    </article>
  );
}
export function EmptyState({ icon: Icon = FileText, title, message }) {
  return (
    <section className="card flex min-h-80 flex-col items-center justify-center p-8 text-center">
      <span className="mb-4 rounded-2xl bg-brand-50 p-5 text-brand-600">
        <Icon size={34} />
      </span>
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-2 max-w-md text-slate-500">{message}</p>
    </section>
  );
}
export function AppShell({ children }) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef(null);
  const firstNav = useRef(null);
  useEffect(() => {
    if (!open) return;
    firstNav.current?.focus();
    const escape = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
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
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const user = identity(currentUser);
  const searchMedicines = can(currentUser, "inventory.view");
  const searchInvoices = can(currentUser, "sales.view");
  return (
    <div className="min-h-screen lg:flex">
      <aside
        aria-label="Main navigation"
        className={`${open ? "visible translate-x-0" : "invisible -translate-x-full"} fixed inset-y-0 left-0 z-30 flex w-72 flex-col overflow-y-auto bg-white p-5 shadow-xl transition-transform lg:sticky lg:top-0 lg:visible lg:h-screen lg:translate-x-0 lg:shadow-none`}
      >
        <div className="flex items-center gap-3 px-2">
          <img src={logo} alt="Pharma Sense" className="h-10 w-10" />
          <div>
            <h2 className="font-bold text-brand-700">Pharma Sense</h2>
            <p className="text-xs text-slate-400">Pharmacy Management System</p>
          </div>
        </div>
        <p className="mt-10 px-3 text-xs font-bold tracking-wider text-slate-400">
          MAIN MENU
        </p>
        <nav className="mt-3 space-y-1">
          {links
            .filter(([to]) => canOpen(currentUser, to.slice(1)))
            .map(([to, Icon, label], i) => (
              <div key={to}>
                {i === 5 && <div className="my-4 border-t border-slate-100" />}
                <NavLink
                  ref={i === 0 ? firstNav : undefined}
                  to={to}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium ${isActive ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50"}`
                  }
                >
                  <Icon size={19} />
                  {label}
                  <ChevronRight className="ml-auto opacity-40" size={15} />
                </NavLink>
              </div>
            ))}
        </nav>
        <button
          onClick={() => {
            logout();
            navigate("/login");
          }}
          className="mt-auto flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold text-slate-500 hover:bg-slate-50"
        >
          <LogOut size={19} />
          Log out
        </button>
      </aside>
      {open && (
        <button
          onClick={() => setOpen(false)}
          aria-label="Close menu"
          className="fixed inset-0 z-20 bg-slate-900/30 lg:hidden"
        />
      )}
      <main className="min-w-0 flex-1">
        <header className="flex h-20 items-center justify-between border-b border-slate-100 bg-white px-4 sm:px-8">
          <button
            ref={menuButton}
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
            className="rounded-lg p-2 text-slate-600 lg:hidden"
          >
            <Menu />
          </button>
          {(searchMedicines || searchInvoices) && (
            <GlobalSearch
              medicines={searchMedicines}
              invoices={searchInvoices}
            />
          )}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">
              {user.initials}
            </div>
            <div className="hidden sm:block">
              <strong className="block text-sm">{user.fullName}</strong>
              <small className="capitalize text-slate-400">
                {currentUser?.role}
              </small>
            </div>
          </div>
        </header>
        <div className="p-4 sm:p-8">{children}</div>
      </main>
    </div>
  );
}
