import { useEffect, useId, useRef, useState } from "react";
import { CircleCheck, Globe, Plus, Search } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import { PasswordInput } from "../../components/PasswordInput";
import { Layout, SectionHeading } from "../../components/app/PageLayout";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import { useApiPage } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { apiRequest } from "../../services/api";
import { VerificationCode } from "../../components/auth/VerificationCode";
import { statusLabel } from "../../services/records";

export function Users() {
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState(null);
  const [feedback, setFeedback] = useState("");
  const nextFocus = useRef(null);
  const request = useApiPage("/users", { q: query.trim() });

  useEffect(() => {
    if (!request.data || !nextFocus.current) return;
    const { action, fallback } = nextFocus.current;
    const target =
      document.getElementById(action) ??
      (fallback ? document.getElementById(fallback) : null) ??
      document.getElementById("staff-add");
    target?.focus();
    nextFocus.current = null;
  }, [request.data]);

  function saved(message) {
    nextFocus.current = editor?.user
      ? {
          action: `staff-${editor.user.id}-${editor.mode}`,
          fallback: `staff-${editor.user.id}-edit`,
        }
      : { action: "staff-add" };
    setEditor(null);
    setFeedback(message);
    request.refresh();
  }

  return (
    <Layout>
      <PageHeading
        title="Users"
        description="Manage staff accounts and access to store operations."
        action={
          <button
            id="staff-add"
            className="btn-primary"
            disabled={!request.data}
            onClick={() => setEditor({ mode: "create" })}
          >
            <Plus size={18} /> Add staff
          </button>
        }
      />
      {feedback && (
        <p className="mb-4 text-sm text-brand-700" role="status">
          {feedback}
        </p>
      )}
      <section className="card min-w-0 overflow-hidden">
        <div className="panel-toolbar">
          <SectionHeading title="User directory" />
          <label className="search-field min-w-0 max-w-sm">
            <span className="sr-only">Search accounts</span>
            <Search size={16} aria-hidden="true" />
            <input
              className="input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name, email, or phone"
            />
          </label>
        </div>
        <ApiFeedback request={request} loadingText="Loading accounts…" />
        {request.data &&
          (request.items.length ? (
            <ul
              className="min-w-0 divide-y divide-slate-200"
              aria-label="User accounts"
            >
              {request.items.map((user) => (
                <li
                  key={user.id}
                  className="grid min-w-0 items-start gap-3 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,auto)] sm:px-5"
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <h3 className="min-w-0 font-semibold">{user.fullName}</h3>
                      <span
                        className={`status ${user.status === "active" ? "bg-emerald-50 text-emerald-700" : "text-slate-600"}`}
                      >
                        {statusLabel(user.status)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                      <span className="min-w-0">{user.email}</span>
                      <EmailVerificationTag verified={user.emailVerified} />
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {statusLabel(user.role)}
                      {user.phone ? ` · ${user.phone}` : ""}
                    </p>
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-2 md:justify-end">
                    <button
                      id={`staff-${user.id}-edit`}
                      className="btn-secondary"
                      onClick={() => setEditor({ mode: "edit", user })}
                    >
                      Edit<span className="sr-only"> {user.fullName}</span>
                    </button>
                    <button
                      id={`staff-${user.id}-password`}
                      className="btn-secondary"
                      onClick={() => setEditor({ mode: "password", user })}
                    >
                      Reset password
                      <span className="sr-only"> for {user.fullName}</span>
                    </button>
                    {user.status === "active" && (
                      <button
                        id={`staff-${user.id}-remove`}
                        className="btn-secondary text-rose-700"
                        onClick={() => setEditor({ mode: "remove", user })}
                      >
                        Deactivate
                        <span className="sr-only"> {user.fullName}</span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-message">No accounts match your search.</p>
          ))}
        <Pagination request={request} />
      </section>
      {editor && request.data && (
        <AccountDialog
          {...editor}
          options={request.data.permissionOptions}
          close={() => setEditor(null)}
          onSaved={saved}
        />
      )}
    </Layout>
  );
}

function EmailVerificationTag({ verified }) {
  return (
    <span
      className={`status ${verified ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}
    >
      {verified ? "Verified" : "Unverified"}
    </span>
  );
}

const titles = {
  create: "Add staff",
  edit: "Edit account",
  password: "Reset password",
  remove: "Deactivate account",
};

function AccountDialog({ mode, user, options, close, onSaved }) {
  const fieldId = useId();
  const passwordId = useId();
  const passwordHintId = useId();
  const [form, setForm] = useState(() => ({
    fullName: user?.fullName || "",
    email: user?.email || "",
    phone: user?.phone || "",
    status: user?.status === "active" || !user ? "active" : "inactive",
    permissions: user?.permissions || [],
    password: "",
  }));
  const [dirty, setDirty] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const [verifiedChallengeId, setVerifiedChallengeId] = useState(null);
  const write = useWrite();
  const title = titles[mode];
  const editing = mode === "edit";
  const creating = mode === "create";
  const staffFields = creating || (editing && user?.role === "staff");
  const passwordLabel = creating ? "Initial password" : "New password";
  const removing = mode === "remove";
  const accountPath = user ? `/users/${user.id}` : "/users";
  const email = form.email.trim().toLowerCase();
  const canVerify = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  const showVerify =
    creating && canVerify && !challenge && !verifiedChallengeId;

  function clearVerification() {
    setChallenge(null);
    setOtp("");
    setVerifiedChallengeId(null);
  }

  function update(key, value) {
    setDirty(true);
    if (key === "email" && value.trim().toLowerCase() !== email) {
      clearVerification();
      write.setError("");
    }
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function sendVerification() {
    if (!canVerify) return;
    write.submit(
      () =>
        apiRequest("/users/email-verification", {
          method: "POST",
          body: { email },
        }),
      (result) => {
        setChallenge({
          ...result,
          canResendAt: Date.now() + result.resendAfter * 1000,
        });
        setOtp("");
      },
    );
  }

  function confirmVerification() {
    if (!challenge || !/^[0-9]{6}$/.test(otp)) return;
    write.submit(
      () =>
        apiRequest("/users/email-verification/confirm", {
          method: "POST",
          body: { challengeId: challenge.challengeId, otp },
        }),
      (result) => {
        setVerifiedChallengeId(result.challengeId);
        setChallenge(null);
        setOtp("");
      },
    );
  }

  function submit(event) {
    event.preventDefault();
    const { fullName, email, phone, status, permissions, password } = form;
    const profile = { fullName, email, phone };
    if (user?.role !== "owner") profile.permissions = permissions;
    let path = accountPath;
    let options;
    if (creating) {
      if (!verifiedChallengeId) return;
      options = {
        method: "POST",
        body: { ...profile, password, verifiedChallengeId },
      };
    }
    if (editing) options = { method: "PATCH", body: { ...profile, status } };
    if (removing) options = { method: "DELETE" };
    if (mode === "password") {
      path += "/password";
      options = { method: "POST", body: { password } };
    }
    write.submit(
      async () => {
        try {
          return await apiRequest(path, options);
        } catch (error) {
          if (error.code === "EMAIL_VERIFICATION_REQUIRED") clearVerification();
          throw error;
        }
      },
      (account) => {
        const message = {
          create: `${account.fullName} can now sign in.`,
          edit: `${account.fullName}’s account was updated.`,
          password: `Password reset for ${account.fullName}. Existing sessions have been revoked.`,
          remove: `${account.fullName}’s account was deactivated.`,
        };
        onSaved(message[mode]);
      },
    );
  }

  const passwordField = (
    <div>
      <label htmlFor={passwordId} className="block text-sm font-medium">
        {passwordLabel}
      </label>
      <PasswordInput
        id={passwordId}
        label={passwordLabel}
        className="mt-1"
        aria-describedby={passwordHintId}
        autoComplete="new-password"
        required
        minLength={6}
        maxLength={256}
        value={form.password}
        onChange={(event) => update("password", event.target.value)}
      />
      <span id={passwordHintId} className="mt-1 block text-xs text-slate-500">
        Use at least 6 characters.
      </span>
    </div>
  );

  return (
    <Dialog title={title} close={close} busy={write.saving} dirty={dirty}>
      {({ requestClose }) => (
        <form className="dialog-panel max-w-xl" onSubmit={submit}>
          <DialogHeading
            title={title}
            description={user ? `${user.fullName} · ${user.email}` : undefined}
            onClose={requestClose}
          />
          <div className="dialog-body">
            <fieldset className="mt-4 space-y-4" disabled={write.saving}>
              {(creating || editing) && (
                <>
                  <div
                    className={`grid ${staffFields ? "gap-4" : "gap-3 sm:grid-cols-2"}`}
                  >
                    {[
                      ["fullName", "Full name", "text", 120],
                      ["email", "Email address", "email", 254],
                      [
                        "phone",
                        creating ? "Phone" : "Phone (optional)",
                        "tel",
                        30,
                      ],
                    ].map(([key, label, type, maxLength]) => {
                      const verifyField = creating && key === "email";
                      const phoneField = staffFields && key === "phone";
                      const action =
                        verifyField && (showVerify || verifiedChallengeId);
                      const id = `${fieldId}-${key}`;
                      return (
                        <div className="min-w-0" key={key}>
                          <label
                            htmlFor={id}
                            className="block text-sm font-medium"
                          >
                            {label}
                          </label>
                          <div className="relative mt-1">
                            {phoneField && (
                              <Globe
                                size={17}
                                aria-hidden="true"
                                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                              />
                            )}
                            <input
                              id={id}
                              className={`input ${phoneField ? "pl-10" : ""} ${action ? "pr-24" : ""}`}
                              type={type}
                              required={creating || key !== "phone"}
                              maxLength={maxLength}
                              value={form[key]}
                              onChange={(event) =>
                                update(key, event.target.value)
                              }
                            />
                            {verifyField && verifiedChallengeId && (
                              <div
                                role="status"
                                className="absolute inset-y-0 right-2 flex items-center"
                              >
                                <EmailVerificationTag verified />
                              </div>
                            )}
                            {verifyField && showVerify && (
                              <button
                                type="button"
                                className="absolute inset-y-1 right-1 inline-flex items-center gap-1.5 rounded-md bg-brand-50 px-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-100"
                                aria-label="Verify email"
                                onClick={sendVerification}
                              >
                                <CircleCheck size={15} aria-hidden="true" />
                                Verify
                              </button>
                            )}
                          </div>
                          {verifyField && challenge && (
                            <div className="mt-2">
                              <VerificationCode
                                email={email}
                                otp={otp}
                                onChange={setOtp}
                                challenge={challenge}
                                busy={write.saving}
                                onResend={sendVerification}
                                onConfirm={confirmVerification}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {editing && (
                      <label className="text-sm font-medium">
                        Account status
                        <select
                          className="input mt-1"
                          value={form.status}
                          onChange={(event) =>
                            update("status", event.target.value)
                          }
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      </label>
                    )}
                  </div>
                  {creating && passwordField}
                  {user?.role === "owner" ? (
                    <p className="text-sm text-slate-500">
                      Owners have full access.
                    </p>
                  ) : (
                    <fieldset className="min-w-0 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <legend className="px-1 text-sm font-semibold">
                        Staff permissions
                      </legend>
                      {creating && (
                        <div className="space-y-2">
                          <p className="text-xs text-slate-500">
                            Choose the access this staff member needs.{" "}
                            {form.permissions.length} selected.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() =>
                                update("permissions", ["sales.view", "sales.create"])
                              }
                            >
                              Counter
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => update("permissions", ["inventory.view"])}
                            >
                              Stock viewer
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => update("permissions", [])}
                            >
                              Clear selection
                            </button>
                          </div>
                        </div>
                      )}
                      {Object.entries(options).map(([permission, label]) => (
                        <label
                          key={permission}
                          className="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={form.permissions.includes(permission)}
                            onChange={(event) =>
                              update(
                                "permissions",
                                event.target.checked
                                  ? [...form.permissions, permission]
                                  : form.permissions.filter(
                                      (item) => item !== permission,
                                    ),
                              )
                            }
                          />
                          {label}
                        </label>
                      ))}
                    </fieldset>
                  )}
                </>
              )}
              {mode === "password" && passwordField}
              {removing && (
                <p className="text-sm text-slate-600">
                  Deactivating this account blocks sign-in and ends its
                  sessions. Existing invoices, purchases, and stock movements
                  retain the account’s attribution.
                </p>
              )}
            </fieldset>
            {write.error && (
              <p role="alert" className="api-error">
                {write.error}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="btn-secondary"
              type="button"
              disabled={write.saving}
              onClick={requestClose}
            >
              Cancel
            </button>
            <button
              className={
                removing
                  ? "btn-primary bg-rose-700 enabled:hover:bg-rose-800"
                  : "btn-primary"
              }
              disabled={write.saving || (creating && !verifiedChallengeId)}
            >
              {write.saving
                ? "Saving…"
                : creating
                  ? "Create staff"
                  : editing
                    ? "Save changes"
                    : title}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
