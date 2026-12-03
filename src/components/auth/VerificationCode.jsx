import { useEffect, useState } from "react";

export function VerificationCode({
  email,
  otp,
  onChange,
  challenge,
  busy,
  onResend,
  onEdit,
  onConfirm,
}) {
  const [now, setNow] = useState(() => Date.now());
  const seconds = Math.max(0, Math.ceil((challenge.canResendAt - now) / 1000));
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [seconds, now]);

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Enter the six-digit code sent to {email}. It expires in five minutes.
      </p>
      <label className="block text-sm font-medium">
        Verification code
        <input
          className="input mt-1"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={otp}
          onKeyDown={
            onConfirm
              ? (event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (!busy && otp.length === 6) onConfirm();
                  }
                }
              : undefined
          }
          onChange={(event) =>
            onChange(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))
          }
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {onConfirm && (
          <button
            type="button"
            className="btn-primary"
            disabled={busy || otp.length !== 6}
            onClick={onConfirm}
          >
            Confirm code
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          disabled={busy || seconds > 0}
          onClick={onResend}
        >
          {seconds ? `Resend in ${seconds}s` : "Resend code"}
        </button>
        {onEdit && (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={onEdit}
          >
            Edit details
          </button>
        )}
      </div>
    </div>
  );
}
