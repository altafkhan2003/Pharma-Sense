import { useEffect, useState } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import { Layout } from "../../components/app/PageLayout";
import { session } from "../../services/auth";
const KEY = "pharmaSensePreferences";
const defaults = { compact: false, confirmDiscard: true };
export function Settings() {
  const [prefs, setPrefs] = useState(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
    } catch {
      return defaults;
    }
  });
  const [message, setMessage] = useState("");
  useEffect(() => {
    document.body.classList.toggle("compact-tables", prefs.compact);
  }, [prefs.compact]);
  function change(key, value) {
    const next = { ...prefs, [key]: value };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      setPrefs(next);
      setMessage("Preference saved in this browser.");
    } catch {
      setMessage("Browser storage is unavailable. Preference was not saved.");
    }
  }
  const user = session();
  return (
    <Layout>
      <PageHeading
        icon={SettingsIcon}
        title="Settings"
        description="Manage browser preferences and review account capabilities."
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-6">
          <h2 className="text-lg font-bold">Display preferences</h2>
          <p className="mt-1 text-sm text-slate-500">
            Saved only in this browser.
          </p>
          <label className="mt-5 flex items-start gap-3">
            <input
              type="checkbox"
              checked={prefs.compact}
              onChange={(e) => change("compact", e.target.checked)}
              className="mt-1"
            />
            <span>
              <b className="block text-sm">Compact tables</b>
              <span className="text-sm text-slate-500">
                Reduce row spacing in data tables.
              </span>
            </span>
          </label>
          <label className="mt-5 flex items-start gap-3">
            <input
              type="checkbox"
              checked={prefs.confirmDiscard}
              onChange={(e) => change("confirmDiscard", e.target.checked)}
              className="mt-1"
            />
            <span>
              <b className="block text-sm">Confirm discard</b>
              <span className="text-sm text-slate-500">
                Ask before closing a form with entered work.
              </span>
            </span>
          </label>
          {message && (
            <p
              role="status"
              className="mt-5 rounded-lg bg-brand-50 p-3 text-sm text-brand-700"
            >
              {message}
            </p>
          )}
        </section>
        <section className="card p-6">
          <h2 className="text-lg font-bold">Account</h2>
          <dl className="mt-5 space-y-4 text-sm">
            <div>
              <dt className="text-slate-500">Name</dt>
              <dd className="font-semibold">{user?.fullName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Email</dt>
              <dd className="font-semibold">{user?.email}</dd>
            </div>
          </dl>
          <p className="mt-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Profile updates, password reset, and notification delivery require
            an account API. No changes can be saved here yet.
          </p>
        </section>
      </div>
    </Layout>
  );
}
