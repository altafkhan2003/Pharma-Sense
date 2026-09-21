import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { login, register } from "../services/auth";
const logo = "/assets/images/core/logo_pharma_sense.png";
function AuthBrand() {
  return (
    <div className="flex items-center gap-3">
      <img src={logo} className="h-12 w-12" alt="Pharma Sense" />
      <div>
        <h1 className="text-xl font-bold text-brand-700">Pharma Sense</h1>
        <p className="text-sm text-slate-500">Pharmacy Management System</p>
      </div>
    </div>
  );
}
function Field({
  icon: Icon,
  type = "text",
  value,
  onChange,
  placeholder,
  name,
}) {
  const [shown, setShown] = useState(false);
  const pass = type === "password";
  return (
    <div className="relative">
      <Icon className="absolute left-3 top-3 text-slate-400" size={19} />
      <input
        required
        name={name}
        type={pass ? (shown ? "text" : "password") : type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="input pl-10 pr-10"
      />
      {pass && (
        <button
          type="button"
          onClick={() => setShown((visible) => !visible)}
          className="absolute right-3 top-3 text-slate-400"
          aria-label="Toggle password visibility"
          aria-pressed={shown}
        >
          {shown ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      )}
    </div>
  );
}
export function Landing() {
  const modules = [
    [
      "/assets/images/core/core_stock.png",
      "Stock Management",
      "Track and Manage Your inventory in real time.",
    ],
    [
      "/assets/images/core/core_expiry.png",
      "Expiry Alerts",
      "Get notified about medicines nearing expiry.",
    ],
    [
      "/assets/images/core/core_sales.png",
      "Sales & Invoicing",
      "Create invoices and manage daily sales.",
    ],
    [
      "/assets/images/core/core_orders.png",
      "Order Management",
      "Place and track medicine orders with supppliers.",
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
            Complete Pharmacy Management,Simplified.
          </span>
          <h2 className="mt-7 text-4xl font-bold leading-tight tracking-tight text-slate-800 sm:text-6xl">
            Manage Your Pharmacy.
            <br />
            Grow Your <span className="text-brand-600">Business.</span>
          </h2>
          <p className="mt-6 text-lg leading-8 text-slate-600">
            Pharma Sense helps you manage stock,sales,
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
            src="/assets/images/landing/Image 1.png"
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
function Recovery({ close }) {
  const [otp, setOtp] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  function submit(e) {
    e.preventDefault();
    if (!otp) {
      if (!email.includes("@"))
        return setMessage("Enter a valid registered email address.");
      setOtp(true);
      setMessage("");
    } else if (!code.trim()) setMessage("Enter the OTP to continue.");
    else
      setMessage(
        "OTP entry is shown for preview only; no verification is performed.",
      );
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <form onSubmit={submit} className="card w-full max-w-md p-6">
        <h2 className="text-xl font-bold">Reset your password</h2>
        <p className="mt-2 text-sm text-slate-500">
          {otp
            ? `Enter the OTP for ${email}. No email is sent in this local preview.`
            : "Enter your registered email to continue to the OTP step."}
        </p>
        {!otp ? (
          <input
            autoFocus
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input mt-5"
            placeholder="Enter your registered email"
          />
        ) : (
          <input
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="input mt-5"
            inputMode="numeric"
            maxLength="6"
            placeholder="Enter OTP"
          />
        )}
        {message && <p className="mt-3 text-sm text-rose-600">{message}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={close} className="btn-secondary">
            Cancel
          </button>
          <button className="btn-primary">{otp ? "Done" : "Send"}</button>
        </div>
      </form>
    </div>
  );
}
export function Login() {
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    loc.state?.registered ? "Account created. Log in to continue." : "",
  );
  const [recovery, setRecovery] = useState(false);
  function submit(e) {
    e.preventDefault();
    if (login(email, password)) nav("/dashboard");
    else setError("Email or password is incorrect.");
  }
  return (
    <div className="grid min-h-screen place-items-center bg-brand-50 p-5">
      <div className="card w-full max-w-md p-7 sm:p-9">
        <AuthBrand />
        <div className="mt-10 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-50 text-brand-600">
            <User />
          </span>
          <h2 className="mt-4 text-2xl font-bold">Welcome Back</h2>
          <p className="mt-2 text-sm text-slate-500">
            Login to continue to Pharma Sense
          </p>
        </div>
        <form onSubmit={submit} className="mt-7 space-y-4">
          <Field
            icon={Mail}
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
          />
          <Field
            icon={Lock}
            name="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
          />
          <div className="flex justify-between text-sm">
            <label className="flex gap-2 text-slate-500">
              <input type="checkbox" />
              Remember Me
            </label>
            <button
              type="button"
              onClick={() => setRecovery(true)}
              className="font-semibold text-brand-600"
            >
              Forgot Password?
            </button>
          </div>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <button className="btn-primary w-full">
            Login to Dashboard <ArrowRight size={18} />
          </button>
        </form>
        <p className="mt-7 text-center text-sm text-slate-500">
          Don't have an account?{" "}
          <Link to="/register" className="font-semibold text-brand-600">
            Register
          </Link>
        </p>
      </div>
      {recovery && <Recovery close={() => setRecovery(false)} />}
    </div>
  );
}
export function Register() {
  const nav = useNavigate();
  const [data, setData] = useState({
    fullName: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState("");
  const change = (e) => setData({ ...data, [e.target.name]: e.target.value });
  function submit(e) {
    e.preventDefault();
    const result = register(data);
    if (result) setError(result);
    else nav("/login", { state: { registered: true } });
  }
  return (
    <div className="grid min-h-screen place-items-center bg-brand-50 p-5">
      <div className="card w-full max-w-md p-7 sm:p-9">
        <AuthBrand />
        <div className="mt-9">
          <h2 className="text-2xl font-bold">Create Your Account</h2>
          <p className="mt-2 text-sm text-slate-500">
            Let's get yout personal details first.
          </p>
        </div>
        <form onSubmit={submit} className="mt-7 space-y-4">
          <Field
            icon={User}
            name="fullName"
            value={data.fullName}
            onChange={change}
            placeholder="Owner Full Name"
          />
          <Field
            icon={Mail}
            name="email"
            type="email"
            value={data.email}
            onChange={change}
            placeholder="Email"
          />
          <Field
            icon={User}
            name="phone"
            type="tel"
            value={data.phone}
            onChange={change}
            placeholder="Phone Number (Optional)"
          />
          <Field
            icon={Lock}
            name="password"
            type="password"
            value={data.password}
            onChange={change}
            placeholder="Password"
          />
          <Field
            icon={Lock}
            name="confirmPassword"
            type="password"
            value={data.confirmPassword}
            onChange={change}
            placeholder="Confirm Password"
          />
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <button className="btn-primary w-full">Create account</button>
        </form>
        <p className="mt-7 text-center text-sm text-slate-500">
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-brand-600">
            Login
          </Link>
        </p>
      </div>
    </div>
  );
}
