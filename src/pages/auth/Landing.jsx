import stockImage from "../../../assets/images/core/core_stock.png";
import expiryImage from "../../../assets/images/core/core_expiry.png";
import salesImage from "../../../assets/images/core/core_sales.png";
import ordersImage from "../../../assets/images/core/core_orders.png";
import landingImage from "../../../assets/images/landing/Image 1.png";
import { Link } from "react-router-dom";
import { LogIn, ShieldCheck } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";

export function Landing() {
  const modules = [
    [
      stockImage,
      "Stock Management",
      "Track and manage inventory in this browser.",
    ],
    [expiryImage, "Expiry Alerts", "Review medicines nearing expiry."],
    [
      salesImage,
      "Sales & Invoicing",
      "Create invoices and manage daily sales.",
    ],
    [
      ordersImage,
      "Order Management",
      "Create and track medicine orders with suppliers.",
    ],
  ];
  return (
    <div className="min-h-screen bg-gradient-to-br from-white via-brand-50/40 to-slate-50">
      <header className="mx-auto flex max-w-7xl items-center gap-3 px-5 py-6">
        <AuthBrand />
      </header>
      <main className="mx-auto grid max-w-7xl gap-10 px-5 py-10 lg:grid-cols-[1.1fr_.9fr] lg:items-center">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-brand-100 px-4 py-2 text-sm font-semibold text-brand-700">
            <ShieldCheck size={18} />
            Complete Pharmacy Management, Simplified.
          </span>
          <h2 className="mt-7 text-4xl font-bold leading-tight tracking-tight text-slate-800 sm:text-6xl">
            Manage Your Pharmacy.
            <br />
            Grow Your <span className="text-brand-600">Business.</span>
          </h2>
          <p className="mt-6 text-lg leading-8 text-slate-600">
            Pharma Sense helps you manage stock, sales,
            <br className="hidden sm:block" /> orders and expiry with ease - all
            in one place.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link className="btn-primary" to="/login">
              <LogIn size={18} />
              Login to Dashboard
            </Link>
            <Link className="btn-secondary" to="/register">
              Register
            </Link>
          </div>
          <h3 className="mt-12 text-sm font-bold uppercase tracking-wider text-slate-500">
            Core Modules
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {modules.map(([image, title, text]) => (
              <article className="card flex gap-3 p-4" key={title}>
                <img className="h-10 w-10 object-contain" src={image} alt="" />
                <div>
                  <h4 className="font-semibold">{title}</h4>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {text}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
        <div className="hidden justify-center lg:flex">
          <img
            src={landingImage}
            alt="Pharmacy management dashboard"
            className="max-h-[620px] max-w-full object-contain"
          />
        </div>
      </main>
      <footer className="mx-auto flex max-w-7xl gap-3 px-5 py-8 text-sm text-slate-400">
        <ShieldCheck size={18} />
        v1.0 <span>•</span> Local Data Storage <span>•</span> © 2026 Pharma
        Sense
      </footer>
    </div>
  );
}
