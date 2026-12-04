import { useId, useState } from "react";
import { Plus, Search } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import { PasswordInput } from "../../components/PasswordInput";
import { Layout, SectionHeading, Table } from "../../components/app/PageLayout";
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
  const request = useApiPage("/users", { q: query.trim() });

  function saved(message) {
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
      <section className="card overflow-hidden">
        <div className="panel-toolbar">
          <SectionHeading title="User directory" />
          <label className="search-field max-w-sm">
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
            <Table>
              <thead className="table-head">
                <tr>
                  {["Name", "Email", "Phone", "Role", "Status", "Actions"].map(
                    (label) => (
                      <th key={label} scope="col" className="px-4 py-3">
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {request.items.map((user) => (
                  <tr key={user.id}>
                    <td className="table-cell font-semibold">
                      {user.fullName}
                    </td>
                    <td className="table-cell">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="break-all">{user.email}</span>
                        <EmailVerificationTag verified={user.emailVerified} />
                      </div>
                    </td>
                    <td className="table-cell">{user.phone || "—"}</td>
                    <td className="table-cell">{statusLabel(user.role)}</td>
                    <td className="table-cell">
                      <span
                        className={`status ${user.status === "active" ? "bg-emerald-50 text-emerald-700" : "text-slate-600"}`}
                      >
                        {statusLabel(user.status)}
                      </span>
                    </td>
                    <td className="table-cell">
                      <div className="flex gap-2 whitespace-nowrap">
                        <button
                          className="btn-secondary"
                          onClick={() => setEditor({ mode: "edit", user })}
                        >
                          Edit<span className="sr-only"> {user.fullName}</span>
                        </button>
                        <button
                          className="btn-secondary"
                          onClick={() => setEditor({ mode: "password", user })}
                        >
                          Reset password
                          <span className="sr-only"> for {user.fullName}</span>
                        </button>
                        {user.status === "active" && (
                          <button
                            className="btn-secondary text-rose-700"
                            onClick={() => setEditor({ mode: "remove", user })}
                          >
                            Deactivate
                            <span className="sr-only"> {user.fullName}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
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
  const passwordLabel = creating ? "Initial password" : "New password";
  const removing = mode === "remove";
  const accountPath = user ? `/users/${user.id}` : "/users";
  const email = form.email.trim().toLowerCase();
  const canVerify = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);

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
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      ["fullName", "Full name", "text", 120],
                      ["email", "Email address", "email", 254],
                      [
                        "phone",
                        creating ? "Phone" : "Phone (optional)",
                        "tel",
                        30,
                      ],
                    ].map(([key, label, type, maxLength]) => (
                      <div
                        key={key}
                        className={
                          key === "email" && creating
                            ? "sm:col-span-2"
                            : undefined
                        }
                      >
                        <label className="block text-sm font-medium">
                          {label}
                          <input
                            className="input mt-1"
                            type={type}
                            required={creating || key !== "phone"}
                            maxLength={maxLength}
                            value={form[key]}
                            onChange={(event) =>
                              update(key, event.target.value)
                            }
                          />
                        </label>
                        {creating && key === "email" && (
                          <div className="mt-2 space-y-3">
                            {verifiedChallengeId && (
                              <div role="status">
                                <EmailVerificationTag verified />
                              </div>
                            )}
                            {canVerify &&
                              !challenge &&
                              !verifiedChallengeId && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={sendVerification}
                                >
                                  Verify email
                                </button>
                              )}
                            {challenge && (
                              <VerificationCode
                                email={email}
                                otp={otp}
                                onChange={setOtp}
                                challenge={challenge}
                                busy={write.saving}
                                onResend={sendVerification}
                                onConfirm={confirmVerification}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    ))}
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
              {(creating || mode === "password") && (
                <div>
                  <label
                    htmlFor={passwordId}
                    className="block text-sm font-medium"
                  >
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
                  <span
                    id={passwordHintId}
                    className="mt-1 block text-xs text-slate-500"
                  >
                    Use at least 6 characters.
                  </span>
                </div>
              )}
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
