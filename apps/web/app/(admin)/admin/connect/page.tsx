import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@beam/ui";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { CONNECT_PERMISSION, mcpEnabled, mcpResource } from "@/modules/platform/oauth/server";
import { listConnections } from "@/modules/platform/queries";
import { PageHeader, StatusPill, Surface } from "@/modules/platform/ui/admin-kit";
import { Notice } from "@/modules/platform/ui/admin-list-kit";
import { ConnectionsTable } from "@/modules/platform/ui/connections-panel";
import { CopyButton } from "@/modules/platform/ui/copy-button";

const numbers = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="grid gap-2.5">
      <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold">
        <span aria-hidden="true" className="grid size-5 place-items-center rounded-full bg-primary text-[0.6875rem] text-primary-foreground">
          {n}
        </span>
        {title}
      </h2>
      {children}
    </div>
  );
}

/**
 * `/admin/connect` (`CONNECT_PERMISSION`, or `users.manage` for the list of everyone's
 * connections): connect your own Claude to BEAM. Copy the address, add it in Claude, paste the
 * start prompt. While `ff_platform_mcp_connector` is off the page explains the feature and says
 * who switches it on.
 */
export default async function ConnectPage() {
  const actor = await requireStaff();
  const canConnect = hasPermission(actor, CONNECT_PERMISSION);
  const seesAll = hasPermission(actor, "users.manage");
  if (!canConnect && !seesAll) notFound();
  const locale = await adminLocale();
  const tr = translator(locale);
  const t = (k: string) => tr(`platform.connector.${k}`);
  const isOn = await mcpEnabled();
  const isOwn = (r: { userId: string }) => r.userId === actor.userId;
  const rows = isOn ? await listConnections(await getAppDb(), seesAll ? {} : { userId: actor.userId }) : [];
  rows.sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)));

  const url = mcpResource();
  const command = `claude mcp add --transport http --scope user beam ${url}`;
  const copyable = (value: string) => (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-muted px-3 py-1.5 text-[0.8125rem]">{value}</code>
      <CopyButton value={value} label={t("copy")} copiedLabel={t("copied")} />
    </div>
  );
  const steps = (first: string) => (
    <>
      <ol className="grid list-decimal gap-1.5 pl-5">
        <li>{first}</li>
        <li>{t("step_2")}</li>
        <li>{t("step_3")}</li>
      </ol>
      <p className="text-[0.75rem] text-muted-foreground">{t("team_note")}</p>
    </>
  );

  return (
    <div className="grid gap-4">
      <PageHeader
        title={t("title")}
        description={t("intro")}
        actions={
          rows.some(isOwn) ? (
            <span data-testid="connector-connected">
              <StatusPill tone="ok">{t("connected")}</StatusPill>
            </span>
          ) : null
        }
      />

      {!isOn ? (
        <Notice tone="warn" data-testid="connector-off" {...(hasPermission(actor, "flags.manage") ? { action: { href: "/admin/settings/flags", label: t("off_action") } } : {})}>
          {t("off")}
        </Notice>
      ) : !canConnect ? (
        <Notice tone="info">{t("error_no_permission")}</Notice>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Surface className="grid min-w-0 content-start gap-5">
            <Step n={1} title={t("step_address")}>
              {copyable(url)}
            </Step>
            <Step n={2} title={t("step_add")}>
              <Tabs defaultValue="web" className="gap-3 text-[0.8125rem]">
                <TabsList aria-label={t("step_add")}>
                  <TabsTrigger value="web">{t("tab_web")}</TabsTrigger>
                  <TabsTrigger value="desktop">{t("tab_desktop")}</TabsTrigger>
                  <TabsTrigger value="code">{t("tab_code")}</TabsTrigger>
                </TabsList>
                <TabsContent value="web" className="grid gap-2.5">
                  {steps(t("web_1"))}
                </TabsContent>
                <TabsContent value="desktop" className="grid gap-2.5">
                  {steps(t("desktop_1"))}
                </TabsContent>
                <TabsContent value="code">
                  <ol className="grid list-decimal gap-1.5 pl-5">
                    <li>
                      <span className="mb-1.5 block">{t("code_1")}</span>
                      {copyable(command)}
                    </li>
                    <li>{t("code_2")}</li>
                    <li>{t("code_3")}</li>
                  </ol>
                </TabsContent>
              </Tabs>
            </Step>
          </Surface>

          <Surface className="grid min-w-0 content-start gap-5 text-[0.8125rem]">
            <Step n={3} title={t("step_start")}>
              <div className="grid gap-2 rounded-lg border border-border bg-muted p-3" data-testid="connector-prompt">
                <p className="whitespace-pre-line">{t("start_prompt")}</p>
                <CopyButton value={t("start_prompt")} label={t("copy")} copiedLabel={t("copied")} className="justify-self-end" />
              </div>
            </Step>
            <div className="grid gap-1">
              <h3 className="text-[0.8125rem] font-semibold">{t("examples_title")}</h3>
              <ul>
                {numbers(3).map((n) => (
                  <li key={n} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0 last:pb-0">
                    <span>{t(`example_${n}`)}</span>
                    <CopyButton value={t(`example_${n}`)} label={t("copy")} copiedLabel={t("copied")} />
                  </li>
                ))}
              </ul>
            </div>
          </Surface>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {(["can", "only"] as const).map((list) => (
          <Surface key={list} className="grid content-start gap-2 text-[0.8125rem]">
            <h2 className="text-[0.9375rem] font-semibold">{t(`${list}_title`)}</h2>
            <ul className="grid list-disc gap-1.5 pl-4 marker:text-muted-foreground">
              {numbers(3).map((n) => (
                <li key={n}>{t(`${list}_${n}`)}</li>
              ))}
            </ul>
          </Surface>
        ))}
      </div>

      {rows.length ? (
        <section className="grid gap-2 pt-2" aria-labelledby="connections-title">
          <h2 id="connections-title" className="text-[0.9375rem] font-semibold">
            {t("connections_title")}
          </h2>
          {seesAll ? <p className="text-[0.8125rem] text-muted-foreground">{t("connections_all_intro")}</p> : null}
          <ConnectionsTable tr={tr} locale={locale} rows={rows} showUser={seesAll} />
        </section>
      ) : null}
    </div>
  );
}
