import { useEffect, useId, useRef, useState } from "react";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import {
  Link,
  useLocation,
  useNavigate,
  useOutletContext,
} from "react-router-dom";
import { ArrowRight, CircleCheck, KeyRound, Lock, Mail } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { PharmacyArtwork } from "../../components/auth/PharmacyArtwork";
import { Field } from "../../components/auth/Field";
import { PasswordInput } from "../../components/PasswordInput";
import {
  confirmPasswordResetOTP,
  login,
  requestPasswordResetOTP,
} from "../../services/auth";
import { errorText } from "../../services/api";

function Recovery({ close, initialEmail, onComplete }) {
  const passwordId = useId();
  const confirmationId = useId();
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [stage, setStage] = useState("request");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const emailInput = useRef(null);
  const codeInput = useRef(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  useEffect(() => {
    if (stage === "request") emailInput.current?.focus();
    if (stage === "reset") codeInput.current?.focus();
  }, [stage]);

  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [seconds, now]);

  async function sendCode(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await requestPasswordResetOTP(email);
      const requestedAt = Date.now();
      setNow(requestedAt);
      setResendAt(requestedAt + 60_000);
      setOtp("");
      setMessage(
        result.message ||
          "If this email belongs to an active account, check your inbox for a reset code.",
      );
      setStage("reset");
      codeInput.current?.focus();
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(e) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await confirmPasswordResetOTP(email, otp, newPassword);
      onComplete(email);
      setStage("done");
      setMessage(result.message || "Your password has been updated.");
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Password recovery" close={close} busy={busy}>
      {({ requestClose }) => (
        <section className="dialog-panel max-w-md">
          <DialogHeading title="Password recovery" onClose={requestClose} />
          <div className="dialog-body">
            {stage === "done" ? (
              <>
                <div
                  className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4 text-emerald-900"
                  role="status"
                >
                  <CircleCheck size={24} aria-hidden="true" />
                  <p className="text-sm font-medium">{message}</p>
                </div>
                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    onClick={requestClose}
                    className="btn-primary"
                  >
                    Back to sign in
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4">
                  <KeyRound
                    className="mt-0.5 shrink-0 text-emerald-700"
                    size={22}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      {stage === "request"
                        ? "1 of 2 · Request a code"
                        : "2 of 2 · Set a new password"}
                    </p>
                    <p className="mt-1 text-sm leading-5 text-slate-700">
                      {stage === "request"
                        ? "Enter the email you use to sign in to Pharma Sense."
                        : "Enter the 6-digit code and choose a new password. Codes expire after 5 minutes."}
                    </p>
                  </div>
                </div>
                <form
                  onSubmit={stage === "request" ? sendCode : resetPassword}
                  className="mt-5 space-y-4"
                >
                  {stage === "request" ? (
                    <label className="block text-sm font-medium text-slate-700">
                      Email address
                      <input
                        ref={emailInput}
                        type="email"
                        autoComplete="email"
                        required
                        maxLength={254}
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setError("");
                        }}
                        readOnly={busy}
                        placeholder="name@example.com"
                        className="input mt-1"
                      />
                    </label>
                  ) : (
                    <div className="rounded-lg border border-slate-200 p-3 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <span className="min-w-0 break-all font-medium text-slate-800">
                          {email}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          className="workspace-link font-semibold"
                          onClick={() => {
                            setOtp("");
                            setNewPassword("");
                            setConfirmPassword("");
                            setMessage("");
                            setError("");
                            setStage("request");
                          }}
                        >
                          Change email
                        </button>
                      </div>
                      {message && (
                        <p role="status" className="mt-1 text-slate-600">
                          {message}
                        </p>
                      )}
                    </div>
                  )}
                  {stage === "reset" && (
                    <>
                      <label className="block text-sm font-medium text-slate-700">
                        Reset code
                        <input
                          ref={codeInput}
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          required
                          value={otp}
                          onChange={(e) =>
                            setOtp(
                              e.target.value.replace(/\D/g, "").slice(0, 6),
                            )
                          }
                          placeholder="000000"
                          className="input mt-1 font-mono tracking-widest"
                        />
                      </label>
                      <div>
                        <label
                          htmlFor={passwordId}
                          className="block text-sm font-medium text-slate-700"
                        >
                          New password
                        </label>
                        <PasswordInput
                          id={passwordId}
                          label="New password"
                          autoComplete="new-password"
                          minLength={8}
                          maxLength={256}
                          required
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="At least 8 characters"
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={confirmationId}
                          className="block text-sm font-medium text-slate-700"
                        >
                          Confirm new password
                        </label>
                        <PasswordInput
                          id={confirmationId}
                          label="Confirm new password"
                          autoComplete="new-password"
                          minLength={8}
                          maxLength={256}
                          required
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="mt-1"
                        />
                      </div>
                    </>
                  )}
                  {stage === "reset" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="text-slate-600">
                        Check Spam if the email is missing.
                      </span>
                      <button
                        type="button"
                        disabled={busy || seconds > 0}
                        onClick={sendCode}
                        className="workspace-link font-semibold disabled:text-slate-500"
                      >
                        {seconds ? `Resend in ${seconds}s` : "Resend code"}
                      </button>
                    </div>
                  )}
                  {error && (
                    <p role="alert" className="text-sm text-rose-600">
                      {error}
                    </p>
                  )}
                  <div className="flex flex-wrap justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={requestClose}
                      disabled={busy}
                      className="btn-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="btn-primary"
                    >
                      {busy
                        ? stage === "request"
                          ? "Sending…"
                          : "Please wait…"
                        : stage === "request"
                          ? "Send reset code"
                          : "Reset password"}
                    </button>
                  </div>
                </form>
              </>
            )}
            {stage !== "done" && (
              <p className="mt-5 border-t border-slate-200 pt-3 text-sm text-slate-600">
                Still need help? Ask your pharmacy owner to reset your password.
              </p>
            )}
          </div>
        </section>
      )}
    </Dialog>
  );
}

export function Login({ embedded = false, embeddedError } = {}) {
  const nav = useNavigate();
  const loc = useLocation();
  const registrationAvailable = useOutletContext()?.registrationAvailable;
  const [email, setEmail] = useState(loc.state?.registeredEmail ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    embeddedError || loc.state?.sessionError || "",
  );
  const setupMessage = !embedded && loc.state?.setupMessage;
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
          {setupMessage && (
            <p role="status" className="mt-3 text-sm text-slate-700">
              {setupMessage}
            </p>
          )}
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
          {registrationAvailable && !embedded && (
            <p className="mt-5 text-sm">
              <Link className="workspace-link font-semibold" to="/register">
                Register a shop
              </Link>
            </p>
          )}
        </div>
      </main>
      {recovery && (
        <Recovery
          close={() => setRecovery(false)}
          initialEmail={email}
          onComplete={(accountEmail) => {
            setEmail(accountEmail);
            setPassword("");
            setError("");
          }}
        />
      )}
    </div>
  );
}
