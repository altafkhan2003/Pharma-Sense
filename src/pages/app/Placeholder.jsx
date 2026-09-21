import { Boxes, FileText } from "lucide-react";
import { EmptyState, PageHeading } from "../../components/AppShell";
import { Layout } from "../../components/app/PageLayout";

export function Placeholder() {
  const key = location.pathname.slice(1);
  const defs = {
    reports: [
      FileText,
      "Reports",
      "This workspace is ready for your first report.",
    ],
    suppliers: [
      Boxes,
      "Suppliers",
      "This workspace is ready for your first supplier.",
    ],
    settings: [
      Boxes,
      "Settings",
      "This workspace is ready for your first setting.",
    ],
  };
  const [Icon, title, message] = defs[key] || defs.orders;
  return (
    <Layout>
      <PageHeading icon={Icon} title={title} description={message} />
      <EmptyState icon={Icon} title={title} message={message} />
    </Layout>
  );
}
