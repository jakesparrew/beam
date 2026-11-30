import { notFound, redirect } from "next/navigation";
import { getSession, hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { translator } from "@/lib/i18n";
import { AUTHORIZE_PARAMS, checkAuthorizeRequest, CONNECT_PERMISSION, mcpEnabled, type AuthorizeParams } from "@/modules/platform/oauth/server";
import { ConsentForm } from "@/modules/platform/ui/connection-buttons";

/**
 * `/admin/oauth/authorize`: the authorization endpoint of the Claude connector, a consent screen.
 * `requireStaff()` is the back-office's own gate: without a staff session that passed MFA the
 * browser goes to the login (and the MFA step) and comes back here with the whole request.
 * The screen names the client, the host the browser returns to and what the client may do; the
 * answer is a Server Action. A request that is wrong in a way the client can handle goes back to
 * the client as an OAuth error; an unknown client or redirect URI is only ever shown here.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await mcpEnabled())) notFound();
  const actor = await requireStaff();
  const session = (await getSession())!;
  const tr = translator(session.user.locale);
  const t = (k: string, p?: Record<string, string | number>) => tr(`platform.connector.${k}`, p);

  const query = await searchParams;
  const params: AuthorizeParams = {};
  for (const key of AUTHORIZE_PARAMS) {
    const value = query[key];
    if (typeof value === "string") params[key] = value;
  }
  const check = await checkAuthorizeRequest(await getAppDb(), params);
  if (check.kind === "redirect") redirect(check.url as never);

  const problem = check.kind === "invalid" ? check.reason : hasPermission(actor, CONNECT_PERMISSION) ? null : "no_permission";
  if (check.kind === "invalid" || problem) {
    return (
      <header className="grid gap-2" data-testid="connector-error">
        <h1 className="text-2xl font-semibold">{t("error_title")}</h1>
        <p className="text-sm text-muted-foreground">{t(`error_${problem}`)}</p>
      </header>
    );
  }

  const { request } = check;
  return (
    <>
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold">{t("consent_title", { client: request.clientName })}</h1>
        <p className="text-sm text-muted-foreground">{t("consent_intro", { client: request.clientName, name: session.user.name ?? session.user.email })}</p>
      </header>
      <ul className="grid list-disc gap-2 pl-5 text-sm">
        <li>{t("consent_can")}</li>
        <li>{t("consent_cannot")}</li>
      </ul>
      <p className="rounded-lg border border-border bg-card px-3 py-2 text-sm" data-testid="connector-redirect">
        {t("consent_redirect", { host: request.redirectHost })}
        {request.isLoopback ? ` ${t("consent_loopback")}` : ""}
      </p>
      <ConsentForm params={params as Record<string, string>} labels={{ allow: t("allow"), deny: t("deny"), working: t("working"), failed: t("failed") }} />
      <p className="text-xs text-muted-foreground">{t("consent_revoke_hint")}</p>
    </>
  );
}
