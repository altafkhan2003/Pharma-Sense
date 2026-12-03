import { useId, useRef, useState } from "react";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail } from "lucide-react";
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

function Recovery({ close }) {
  const passwordId = useId();
  const confirmationId = useId();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [stage, setStage] = useState("request");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function sendCode(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await requestPasswordResetOTP(email);
      setMessage(result.message || "Check your email for the 6-digit code.");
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
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  {message}
                </p>
                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    onClick={requestClose}
                    className="btn-primary"
                  >
                    Back to Login
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Request a password reset code for your email address.
                </p>
                <form
                  onSubmit={stage === "request" ? sendCode : resetPassword}
                  className="mt-5 space-y-3"
                >
                  <label className="block text-sm font-medium text-slate-700">
                    Email address
                    <input
                      type="email"
                      required
                      maxLength={254}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      readOnly={stage === "reset"}
                      placeholder="Enter your account email"
                      className="input mt-1"
                    />
                  </label>
                  {stage === "request" && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={(event) => {
                        if (event.currentTarget.form.reportValidity()) {
                          setError("");
                          setStage("reset");
                        }
                      }}
                    >
                      I have a code
                    </button>
                  )}
                  {stage === "reset" && (
                    <>
                      <label className="block text-sm font-medium text-slate-700">
                        6-digit OTP
                        <input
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
                          placeholder="Enter the code from your email"
                          className="input mt-1"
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
                  {message && (
                    <p className="text-sm text-emerald-700">{message}</p>
                  )}
                  {error && (
                    <p role="alert" className="text-sm text-rose-600">
                      {error}
                    </p>
                  )}
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={requestClose}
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
                        ? "Please wait…"
                        : stage === "request"
                          ? "Send reset code"
                          : "Reset Password"}
                    </button>
                  </div>
                </form>
              </>
            )}
            <p className="mt-4 text-sm text-slate-600">
              If you cannot receive a code, ask the pharmacy owner to reset your
              password in Users.
            </p>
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
        </div>
      </main>
      {recovery && <Recovery close={() => setRecovery(false)} />}
    </div>
  );
}
