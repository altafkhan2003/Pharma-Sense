import { useCurrentUser } from "./Protected";
import { canOpen } from "../../services/permissions";
import { EmptyState } from "../AppShell";
import { ShieldAlert } from "lucide-react";
import { Layout } from "../app/PageLayout";

export function RequirePage({ page, children }) {
  const user = useCurrentUser();
  if (canOpen(user, page)) return children;
  return (
    <Layout>
      <div role="alert">
        <EmptyState
          icon={ShieldAlert}
          title="Access restricted"
          message="Ask the pharmacy owner for access to this page."
        />
      </div>
    </Layout>
  );
}
