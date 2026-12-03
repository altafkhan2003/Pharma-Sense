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
                    <td className="table-cell">{user.email}</td>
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
          defaults={request.data.defaultPermissions}
          close={() => setEditor(null)}
          onSaved={saved}
        />
      )}
    </Layout>
  );
}

const titles = {
  create: "Add staff",
  edit: "Edit account",
  password: "Reset password",
  remove: "Deactivate account",
};

function AccountDialog({ mode, user, options, defaults, close, onSaved }) {
  const passwordId = useId();
  const passwordHintId = useId();
  const [form, setForm] = useState(() => ({
    fullName: user?.fullName || "",
    email: user?.email || "",
    phone: user?.phone || "",
    status: user?.status === "active" || !user ? "active" : "inactive",
    permissions: user?.permissions || defaults,
    password: "",
  }));
  const [dirty, setDirty] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const write = useWrite();
  const title = titles[mode];
  const editing = mode === "edit";
  const creating = mode === "create";
  const passwordLabel = creating ? "Initial password" : "New password";
  const removing = mode === "remove";
  const accountPath = user ? `/users/${user.id}` : "/users";

  function update(key, value) {
    setDirty(true);
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function submit(event, resend = false) {
    event?.preventDefault();
    const { fullName, email, phone, status, permissions, password } = form;
    const profile = { fullName, email, phone };
    if (user?.role !== "owner") profile.permissions = permissions;
    let path = accountPath;
    let options;
    if (creating && (!challenge || resend)) {
      write.submit(
        () =>
          apiRequest(accountPath, {
            method: "POST",
            body: { ...profile, password },
          }),
        (result) => {
          setChallenge({
            ...result,
            canResendAt: Date.now() + result.resendAfter * 1000,
          });
          setOtp("");
        },
      );
      return;
    }
    if (creating) {
      path += "/confirm";
      options = {
        method: "POST",
        body: { challengeId: challenge.challengeId, otp },
      };
    }
    if (editing) options = { method: "PATCH", body: { ...profile, status } };
    if (removing) options = { method: "DELETE" };
    if (mode === "password") {
      path += "/password";
      options = { method: "POST", body: { password } };
    }
    write.submit(
      () => apiRequest(path, options),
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
              {challenge && (
                <VerificationCode
                  email={form.email}
                  otp={otp}
                  onChange={setOtp}
                  challenge={challenge}
                  busy={write.saving}
                  onResend={() => submit(null, true)}
                  onEdit={() => {
                    setChallenge(null);
                    setOtp("");
                    write.setError("");
                  }}
                />
              )}
              {!challenge && (creating || editing) && (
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
                      <label className="text-sm font-medium" key={key}>
                        {label}
                        <input
                          className="input mt-1"
                          type={type}
                          required={creating || key !== "phone"}
                          maxLength={maxLength}
                          value={form[key]}
                          onChange={(event) => update(key, event.target.value)}
                        />
                      </label>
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
                        <p className="text-xs text-slate-500">
                          Default permissions are selected. Clear any
                          permissions this staff member should lack.
                        </p>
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
              {!challenge && (creating || mode === "password") && (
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
              disabled={write.saving}
            >
              {write.saving
                ? "Saving…"
                : creating
                  ? challenge
                    ? "Verify and create staff"
                    : "Send verification code"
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
