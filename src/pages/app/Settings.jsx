import { useEffect, useState } from "react";
import { SlidersHorizontal, UserRound } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import { AdminAudit } from "../../components/app/AdminAudit";
import { StoreProfile } from "../../components/app/StoreProfile";
import {
  Layout,
  RecordFacts,
  SectionHeading,
} from "../../components/app/PageLayout";
import { useCurrentUser } from "../../components/auth/Protected";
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
  const user = useCurrentUser();
  return (
    <Layout>
      <PageHeading
        title="Settings"
        description="Manage browser preferences and review account capabilities."
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="card p-4 sm:p-5">
          <SectionHeading
            icon={SlidersHorizontal}
            title="Display preferences"
          />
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
        <section className="card p-4 sm:p-5">
          <SectionHeading icon={UserRound} title="Account" />
          <div className="mt-4">
            <RecordFacts
              items={[
                ["Name", user?.fullName],
                ["Email", user?.email],
              ]}
            />
          </div>
        </section>
        <StoreProfile canEdit={user?.role === "owner"} />
        {user?.role === "owner" && <AdminAudit />}
      </div>
    </Layout>
  );
}
