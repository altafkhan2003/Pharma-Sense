import { Link } from "react-router-dom";
import {
  ArrowRight,
  Boxes,
  CalendarClock,
  PackagePlus,
  ShoppingCart,
} from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { PharmacyArtwork } from "../../components/auth/PharmacyArtwork";

const modules = [
  [Boxes, "Stock Management", "Track and manage your pharmacy inventory."],
  [CalendarClock, "Expiry Alerts", "Review medicines nearing expiry."],
  [
    ShoppingCart,
    "Sales & Invoicing",
    "Create invoices and manage daily sales.",
  ],
  [
    PackagePlus,
    "Order Management",
    "Create and track medicine orders with suppliers.",
  ],
];

export function Landing() {
  return (
    <div className="public-shell">
      <header className="public-header">
        <AuthBrand subtitle />
        <Link className="btn-secondary" to="/login">
          Sign in
        </Link>
      </header>
      <main className="public-content pb-8">
        <section className="pharmacy-banner landing-banner">
          <div className="min-w-0">
            <h1>
              Manage your pharmacy.
              <br />
              Grow your business.
            </h1>
            <p className="mb-4 mt-3 max-w-xs">
              Manage stock, invoicing, purchase orders and expiry in one place.
            </p>
            <Link className="btn-primary" to="/login">
              <ArrowRight size={18} aria-hidden="true" />
              Login to Dashboard
            </Link>
          </div>
          <PharmacyArtwork />
        </section>
        <section className="mt-6" aria-labelledby="core-modules">
          <h2 id="core-modules" className="mb-3 text-xl font-bold">
            Core modules
          </h2>
          <div className="metric-grid">
            {modules.map(([Icon, title, text]) => (
              <article className="card p-3 sm:p-5" key={title}>
                <span className="metric-icon mb-2 bg-brand-50 text-brand-600">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <h3 className="font-bold">{title}</h3>
                <p className="mt-1 text-slate-600">{text}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
