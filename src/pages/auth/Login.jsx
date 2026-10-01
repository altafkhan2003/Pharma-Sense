import { useState } from "react";
import { Dialog } from "../../components/app/Dialog";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail, User } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import { login } from "../../services/auth";

function Recovery({ close }) {
  return (
    <Dialog title="Password recovery" close={close}>
      {({ requestClose }) => (
        <section className="card w-full max-w-md p-6">
          <h2 className="text-xl font-bold">Password recovery</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Password reset needs an account API that can verify your identity
            and send a recovery message. That service is not connected in this
            frontend preview. Your password has not been changed.
          </p>
          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={requestClose}
              className="btn-primary"
            >
              Close
            </button>
          </div>
        </section>
      )}
    </Dialog>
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
  const [submitting, setSubmitting] = useState(false);
  function submit(e) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      if (login(email, password)) nav("/dashboard");
      else setError("Email or password is incorrect.");
    } catch {
      setError(
        "Browser storage is unavailable. Please enable it and try again.",
      );
    } finally {
      setSubmitting(false);
    }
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
            onChange={(e) => {
              setEmail(e.target.value);
              setError("");
            }}
            placeholder="Email"
          />
          <Field
            icon={Lock}
            name="password"
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError("");
            }}
            placeholder="Password"
          />
          <div className="flex justify-end text-sm">
            <button
              type="button"
              onClick={() => setRecovery(true)}
              className="font-semibold text-brand-600"
            >
              Forgot Password?
            </button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-rose-600">
              {error}
            </p>
          )}
          <button disabled={submitting} className="btn-primary w-full">
            {submitting ? "Signing in…" : "Login to Dashboard"}{" "}
            <ArrowRight size={18} />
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
