import { UserRound } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import { Layout } from "../../components/app/PageLayout";
import { useCurrentUser } from "../../components/auth/Protected";

export function Profile() {
  const user = useCurrentUser();
  return (
    <Layout>
      <PageHeading icon={UserRound} title="Profile" />
      <dl className="card max-w-xl divide-y px-4">
        {[
          ["Name", user.fullName],
          ["Email", user.email],
          ["Role", user.role],
        ].map(([label, value]) => (
          <div
            key={label}
            className="grid gap-1 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]"
          >
            <dt className="text-slate-600">{label}</dt>
            <dd
              className={`break-words font-medium ${label === "Role" ? "capitalize" : ""}`}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </Layout>
  );
}
