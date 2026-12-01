import { useRef, useState } from "react";
import { Dialog } from "../../components/app/Dialog";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail, User } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import {
  confirmPasswordResetOTP,
  login,
  requestPasswordResetOTP,
} from "../../services/auth";
import { errorText } from "../../services/api";

function Recovery({ close }) {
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
      setStage("reset");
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
    <Dialog title="Password recovery" close={close}>
      {({ requestClose }) => (
        <section className="card w-full max-w-md p-6">
          <h2 className="text-xl font-bold">Password recovery</h2>
          {stage === "done" ? (
            <>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                {message}
              </p>
              <div className="mt-6 flex justify-end">
                <button type="button" onClick={requestClose} className="btn-primary">
                  Back to Login
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                We will send a 6-digit password reset code to your email address.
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
                    disabled={stage === "reset"}
                    placeholder="Enter your account email"
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-brand-500"
                  />
                </label>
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
                          setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                        placeholder="Enter the code from Gmail"
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-brand-500"
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      New password
                      <input
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={256}
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-brand-500"
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      Confirm new password
                      <input
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={256}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 outline-none focus:border-brand-500"
                      />
                    </label>
                  </>
                )}
                {message && <p className="text-sm text-emerald-700">{message}</p>}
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
                  <button type="submit" disabled={busy} className="btn-primary">
                    {busy
                      ? "Please wait…"
                      : stage === "request"
                        ? "Send Gmail OTP"
                        : "Reset Password"}
                  </button>
                </div>
              </form>
            </>
          )}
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
      </div>
      {recovery && <Recovery close={() => setRecovery(false)} />}
    </div>
  );
}
