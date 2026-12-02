import { useRef, useState } from "react";
import { Dialog } from "../../components/app/Dialog";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { PharmacyArtwork } from "../../components/auth/PharmacyArtwork";
import { Field } from "../../components/auth/Field";
import { login } from "../../services/auth";
import { errorText } from "../../services/api";

function Recovery({ close }) {
  return (
    <Dialog title="Password recovery" close={close}>
      {({ requestClose }) => (
        <section className="dialog-panel max-w-md">
          <header className="dialog-heading">
            <h2>Password recovery</h2>
          </header>
          <p className="dialog-body text-sm leading-6 text-slate-600">
            Ask the pharmacy owner to reset your password in Users.
          </p>
          <div className="dialog-actions">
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
    <div className="public-shell auth-layout">
      <header className="public-header">
        <AuthBrand subtitle />
        {!embedded && (
          <Link to="/" className="btn-secondary">
            Back to landing
          </Link>
        )}
      </header>
      <main className="card auth-card">
        <div className="auth-art" aria-hidden="true">
          <AuthBrand subtitle />
          <p className="mt-3 max-w-xs text-2xl font-bold leading-tight text-white sm:text-3xl">
            Manage your pharmacy in one place.
          </p>
          <PharmacyArtwork />
        </div>
        <div className="auth-panel">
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
                className="workspace-link font-semibold"
              >
                Forgot Password?
              </button>
            </div>
            {error && (
              <p role="alert" className="api-error">
                {error}
              </p>
            )}
            <button disabled={submitting} className="btn-primary w-full">
              {submitting ? "Signing in…" : "Login to Dashboard"}{" "}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
        </div>
      </main>
      {recovery && <Recovery close={() => setRecovery(false)} />}
    </div>
  );
}
