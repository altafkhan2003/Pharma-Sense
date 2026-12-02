import { UserRound } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import {
  Layout,
  RecordFacts,
  SectionHeading,
} from "../../components/app/PageLayout";
import { useCurrentUser } from "../../components/auth/Protected";
import { identity } from "../../services/auth";
import { statusLabel } from "../../services/records";

export function Profile() {
  const user = useCurrentUser();
  const { fullName, initials } = identity(user);
  const role = statusLabel(user.role);
  return (
    <Layout>
      <PageHeading title="Profile" />
      <section className="card space-y-4 p-4 sm:p-5">
        <SectionHeading icon={UserRound} title="Account details" />
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="account-avatar !h-12 !w-12 !text-lg"
            aria-hidden="true"
          >
            {initials}
          </span>
          <div className="min-w-0 break-words">
            <p className="font-bold">{fullName}</p>
            <p className="text-sm text-slate-600">{role}</p>
          </div>
        </div>
        <RecordFacts
          items={[
            ["Name", fullName],
            ["Email", user.email],
            ["Role", role],
          ]}
        />
      </section>
    </Layout>
  );
}
