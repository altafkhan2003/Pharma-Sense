import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail, User } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import { login } from "../../services/auth";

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
