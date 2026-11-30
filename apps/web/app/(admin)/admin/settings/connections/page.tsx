import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { mcpEnabled, mcpResource } from "@/modules/platform/oauth/server";
import { listConnections } from "@/modules/platform/queries";
import { PageHeader } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";
import { ConnectionsTable, ConnectorSetup } from "@/modules/platform/ui/connections-panel";

/**
 * `/admin/settings/connections` (`users.manage`, flag `ff_platform_mcp_connector`): the Claude
 * connector's address and steps, and every staff member's live connection with a Disconnect
 * button. A staff member sees and ends their own on `/admin/account`.
 */
export default async function ConnectionsPage() {
  await requireStaff({ permission: "users.manage" });
  if (!(await mcpEnabled())) notFound();
  const locale = await adminLocale();
  const tr = translator(locale);
  const t = (k: string) => tr(`platform.connector.${k}`);
  const rows = await listConnections(await getAppDb());

  return (
    <div className="grid gap-4">
      <BackLink href="/admin/settings">{tr("platform.settings.title")}</BackLink>
      <PageHeader title={t("title")} description={t("intro")} />
      <ConnectorSetup tr={tr} url={mcpResource()} />
      <div className="grid gap-1 pt-2">
        <h2 className="text-[0.9375rem] font-semibold">{t("connections_title")}</h2>
        <p className="text-[0.8125rem] text-muted-foreground">{t("connections_all_intro")}</p>
      </div>
      <ConnectionsTable tr={tr} locale={locale} rows={rows} showUser />
    </div>
  );
}
