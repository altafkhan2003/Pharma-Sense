import { useCurrentUser } from "./Protected";
import { canOpen } from "../../services/permissions";
import { Layout } from "../app/PageLayout";

export function RequirePage({ page, children }) {
  const user = useCurrentUser();
  if (canOpen(user, page)) return children;
  return (
    <Layout>
      <h1 className="text-2xl font-bold">Access restricted</h1>
      <p role="alert" className="mt-3 text-slate-600">
        Ask the pharmacy owner for access to this page.
      </p>
    </Layout>
  );
}
