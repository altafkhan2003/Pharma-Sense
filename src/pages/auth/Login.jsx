import { useRef, useState } from "react";
import { Dialog } from "../../components/app/Dialog";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import { login } from "../../services/auth";
import { errorText } from "../../services/api";

function Recovery({ close }) {
  return (
    <Dialog title="Password recovery" close={close}>
      {({ requestClose }) => (
        <section className="dialog-panel max-w-md p-5">
          <h2 className="text-xl font-bold">Password recovery</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Ask the pharmacy owner to reset your password in Users.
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
export function Login({ embedded = false, embeddedError } = {}) {
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    embeddedError || loc.state?.sessionError || "",
  );
  const [recovery, setRecovery] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const requestInFlight = useRef(false);
  async function submit(e) {
    e.preventDefault();
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setSubmitting(true);
    setError("");
    try {
      await login(email, password);
      if (!embedded) nav("/dashboard", { replace: true });
    } catch (error) {
      setError(errorText(error));
    } finally {
      requestInFlight.current = false;
      setSubmitting(false);
    }
  }
  return (
    <div className="auth-layout">
      <div className="auth-panel">
        <AuthBrand />
        <h1 className="auth-heading">Sign in</h1>
        <p className="mt-2 text-sm text-slate-600">
          Sign in to manage your pharmacy.
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4">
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
      </div>
      {recovery && <Recovery close={() => setRecovery(false)} />}
    </div>
  );
}
