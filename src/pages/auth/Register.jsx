import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, Mail, User } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import { register } from "../../services/auth";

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
  const [saving, setSaving] = useState(false);
  const change = (e) => {
    const { name, value } = e.target;
    setError("");
    setData((current) => ({ ...current, [name]: value }));
  };
  function submit(e) {
    e.preventDefault();
    if (saving) return;
    if (!data.fullName.trim()) return setError("Enter your full name.");
    setSaving(true);
    try {
      const result = register(data);
      if (result) setError(result);
      else nav("/login", { state: { registered: true } });
    } catch {
      setError(
        "Could not save the account in this browser. Your entries are still here.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="grid min-h-screen place-items-center bg-brand-50 p-5">
      <div className="card w-full max-w-md p-7 sm:p-9">
        <AuthBrand />
        <div className="mt-9">
          <h2 className="text-2xl font-bold">Create Your Account</h2>
          <p className="mt-2 text-sm text-slate-500">
            Enter your details to create a browser-local account.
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
            required={false}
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
          {error && (
            <p role="alert" className="text-sm text-rose-600">
              {error}
            </p>
          )}
          <button disabled={saving} className="btn-primary w-full">
            {saving ? "Saving…" : "Create account"}
          </button>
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
