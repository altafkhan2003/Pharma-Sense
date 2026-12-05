import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, Mail, Store, User } from "lucide-react";
import { AuthBrand } from "../../components/auth/AuthBrand";
import { Field } from "../../components/auth/Field";
import { VerificationCode } from "../../components/auth/VerificationCode";
import { errorText } from "../../services/api";
import { confirmShop, requestShopCode } from "../../services/auth";

const fields = [
  {
    name: "shopName",
    placeholder: "Shop name",
    icon: Store,
    autoComplete: "organization",
    maxLength: 120,
  },
  {
    name: "fullName",
    placeholder: "Your name",
    icon: User,
    autoComplete: "name",
    maxLength: 120,
  },
  {
    name: "email",
    placeholder: "Email",
    type: "email",
    icon: Mail,
    maxLength: 254,
  },
  {
    name: "password",
    placeholder: "Password",
    type: "password",
    icon: Lock,
    autoComplete: "new-password",
    minLength: 8,
    maxLength: 256,
  },
];

export function RegisterShop() {
  const navigate = useNavigate();
  const [details, setDetails] = useState({});
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function submit(event, resend = false) {
    event?.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (challenge && !resend) {
        await confirmShop(challenge.challengeId, otp);
        navigate("/login", {
          replace: true,
          state: {
            registeredEmail: details.email,
            setupMessage: "Your shop is ready. Sign in to manage it.",
          },
        });
        return;
      }
      const next = await requestShopCode(details);
      setChallenge({
        ...next,
        canResendAt: Date.now() + next.resendAfter * 1000,
      });
      setOtp("");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="public-shell auth-layout">
      <header className="public-header">
        <AuthBrand subtitle />
      </header>
      <main className="card mx-auto mt-8 w-full max-w-md p-5 sm:p-8">
        <h1 className="auth-heading">Register a shop</h1>
        <form className="mt-5 space-y-4" onSubmit={submit}>
          {challenge ? (
            <VerificationCode
              email={details.email}
              otp={otp}
              onChange={setOtp}
              challenge={challenge}
              busy={busy}
              onResend={() => submit(null, true)}
              onEdit={() => {
                setChallenge(null);
                setOtp("");
                setError("");
              }}
            />
          ) : (
            <fieldset className="space-y-4" disabled={busy}>
              {fields.map((field) => (
                <Field
                  key={field.name}
                  {...field}
                  value={details[field.name] ?? ""}
                  onChange={(event) =>
                    setDetails({ ...details, [field.name]: event.target.value })
                  }
                />
              ))}
            </fieldset>
          )}
          {error && (
            <p role="alert" className="api-error">
              {error}
            </p>
          )}
          <button className="btn-primary w-full" disabled={busy}>
            {challenge
              ? "Verify email and create shop"
              : "Send verification code"}
          </button>
        </form>
        <Link className="workspace-link mt-4 inline-block text-sm" to="/login">
          Back to sign in
        </Link>
      </main>
    </div>
  );
}
