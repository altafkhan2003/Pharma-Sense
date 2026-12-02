import { useEffect, useRef, useState } from "react";
import { Lock, Mail, User } from "lucide-react";
import { Outlet, useNavigate } from "react-router-dom";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import { errorText } from "../../services/api";
import { createAdministrator, setupStatus } from "../../services/auth";

export function FirstRun() {
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setupStatus(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setStatus(result);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError);
      });
    return () => controller.abort();
  }, [attempt]);

  if (status?.setupRequired === false) return <Outlet />;

  function finish(setupMessage) {
    setStatus({ setupRequired: false });
    navigate("/login", { replace: true, state: { setupMessage } });
  }

  return (
    <div className="public-shell auth-layout">
      <header className="public-header">
        <AuthBrand subtitle />
      </header>
      <main className="card mx-auto mt-8 w-full max-w-md p-5 sm:p-8">
        {error ? (
          <>
            <p role="alert" className="api-error">
              {errorText(error)}
            </p>
            <button
              className="btn-primary mt-4"
              onClick={() => {
                setError(null);
                setAttempt(attempt + 1);
              }}
            >
              Retry
            </button>
          </>
        ) : !status ? (
          <p role="status" className="loading-state">
            <span className="loading-spinner" aria-hidden="true" />
            Opening PharmaSense…
          </p>
        ) : !status.setupAvailable ? (
          <>
            <h1 className="auth-heading">Store setup required</h1>
            <p className="mt-2 text-sm text-slate-600">
              Open PharmaSense on the computer running it to create the
              administrator.
            </p>
          </>
        ) : (
          <AdministratorForm finish={finish} />
        )}
      </main>
    </div>
  );
}

function AdministratorForm({ finish }) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  async function submit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setError("");
    try {
      await createAdministrator({ fullName, email, password });
      finish("Administrator account created. Sign in to continue.");
    } catch (requestError) {
      if (requestError.code === "SETUP_COMPLETE") {
        finish(requestError.message);
      } else {
        setError(errorText(requestError));
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      <h1 className="auth-heading">Create administrator account</h1>
      <p className="mt-2 text-sm text-slate-600">
        Set up your pharmacy’s administrator. Use a password of at least 8
        characters.
      </p>
      <form className="mt-5 space-y-4" onSubmit={submit}>
        <Field
          icon={User}
          name="fullName"
          placeholder="Full name"
          autoComplete="name"
          maxLength={120}
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
        />
        <Field
          icon={Mail}
          name="email"
          placeholder="Email"
          type="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Field
          icon={Lock}
          name="password"
          placeholder="Password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={256}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Field
          icon={Lock}
          name="confirmation"
          placeholder="Confirm password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={256}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
        {error && (
          <p role="alert" className="api-error">
            {error}
          </p>
        )}
        <button disabled={submitting} className="btn-primary w-full">
          {submitting ? "Creating account…" : "Create administrator account"}
        </button>
      </form>
    </>
  );
}
