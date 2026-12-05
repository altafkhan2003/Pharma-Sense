import { useEffect, useRef, useState } from "react";
import { Lock, Mail, User } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import { accessToken, errorText } from "../../services/api";
import {
  confirmAdministrator,
  requestAdministratorCode,
  setupStatus,
} from "../../services/auth";

import { VerificationCode } from "../../components/auth/VerificationCode";

export function FirstRun() {
  const { pathname } = useLocation();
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

  if (status?.setupRequired === false) {
    if (accessToken()) return <Navigate to="/dashboard" replace />;
    return pathname === "/login" ||
      (pathname === "/register" && status.registrationAvailable) ? (
      <Outlet
        context={{ registrationAvailable: status.registrationAvailable }}
      />
    ) : (
      <Navigate
        to="/login"
        replace
        state={{ setupMessage: status.setupMessage }}
      />
    );
  }
  if (status?.setupRequired && pathname === "/") return <Outlet />;
  if (status?.setupRequired && pathname === "/login")
    return <Navigate to="/" replace />;

  function finish(setupMessage) {
    setStatus({ setupRequired: false, setupMessage });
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
          <AdministratorForm
            finish={finish}
            setupCodeRequired={status.setupCodeRequired}
          />
        )}
      </main>
    </div>
  );
}

function AdministratorForm({ finish, setupCodeRequired }) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [error, setError] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  async function submit(event, resend = false) {
    event?.preventDefault();
    if (inFlight.current) return;
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setError("");
    const hostedCode = setupCodeRequired ? setupCode : undefined;
    try {
      if (!challenge || resend) {
        const result = await requestAdministratorCode({
          fullName,
          email,
          password,
          setupCode: hostedCode,
        });
        setChallenge({
          ...result,
          canResendAt: Date.now() + result.resendAfter * 1000,
        });
        setOtp("");
      } else {
        await confirmAdministrator(challenge.challengeId, otp, hostedCode);
        finish("Administrator account created. Sign in to continue.");
      }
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
        {challenge ? (
          <VerificationCode
            email={email}
            otp={otp}
            onChange={setOtp}
            challenge={challenge}
            busy={submitting}
            onResend={() => submit(null, true)}
            onEdit={() => {
              setChallenge(null);
              setOtp("");
              setError("");
            }}
          />
        ) : (
          <fieldset className="space-y-4" disabled={submitting}>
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
            {setupCodeRequired && (
              <Field
                icon={Lock}
                name="setupCode"
                placeholder="Setup code"
                type="password"
                autoComplete="off"
                maxLength={128}
                value={setupCode}
                onChange={(event) => setSetupCode(event.target.value)}
              />
            )}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="api-error">
            {error}
          </p>
        )}
        <button disabled={submitting} className="btn-primary w-full">
          {submitting
            ? "Please wait…"
            : challenge
              ? "Verify and create administrator"
              : "Send verification code"}
        </button>
      </form>
    </>
  );
}
