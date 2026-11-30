/**
 * The Claude connector in the back-office: the address to paste into Claude, three steps, and
 * the live connections with a Disconnect button. `/admin/account` shows one's own;
 * `/admin/settings/connections` shows everyone's with the staff member beside each.
 */
import { EmptyState } from "@beam/ui";
import { formatDateTime, type Locale } from "@beam/core/i18n";
import type { ConnectionRow } from "../queries";
import { Surface, td, th } from "./admin-kit";
import { RevokeConnectionButton } from "./connection-buttons";
import { CopyButton } from "./copy-button";

type Tr = (key: string, params?: Record<string, string | number>) => string;

/** The address and how to add it in Claude. */
export function ConnectorSetup({ tr, url }: { tr: Tr; url: string }) {
  const t = (k: string) => tr(`platform.connector.${k}`);
  const command = `claude mcp add --transport http beam ${url}`;
  return (
    <Surface className="grid gap-4">
      <div className="grid gap-1.5">
        <span className="text-[0.75rem] font-medium text-muted-foreground">{t("url_label")}</span>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-[#faf9f6] px-3 py-1.5 text-[0.8125rem]" data-testid="connector-url">
            {url}
          </code>
          <CopyButton value={url} label={t("copy")} copiedLabel={t("copied")} />
        </div>
      </div>
      <div className="grid gap-1.5">
        <h3 className="text-[0.8125rem] font-semibold">{t("steps_title")}</h3>
        <ol className="grid list-decimal gap-1 pl-5 text-[0.8125rem]">
          <li>{t("step_1")}</li>
          <li>{t("step_2")}</li>
          <li>{t("step_3")}</li>
        </ol>
      </div>
      <div className="grid gap-1.5 text-[0.8125rem]">
        <p className="text-muted-foreground">{t("claude_code")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-[#faf9f6] px-3 py-1.5">{command}</code>
          <CopyButton value={command} label={t("copy")} copiedLabel={t("copied")} />
        </div>
      </div>
    </Surface>
  );
}

/** The live connections; `showUser` adds the staff member column (the page of all connections). */
export function ConnectionsTable({ tr, locale, rows, showUser = false }: { tr: Tr; locale: Locale; rows: ConnectionRow[]; showUser?: boolean }) {
  const t = (k: string) => tr(`platform.connector.${k}`);
  if (rows.length === 0) return <EmptyState title={t("empty")} />;
  return (
    <Surface flush>
      <div className="overflow-x-auto">
        <table className="w-full text-[0.8125rem]" data-testid="connections">
          <caption className="sr-only">{t("connections_title")}</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={th}>
                {t("col_client")}
              </th>
              {showUser ? (
                <th scope="col" className={th}>
                  {t("col_user")}
                </th>
              ) : null}
              <th scope="col" className={th}>
                {t("col_connected")}
              </th>
              <th scope="col" className={th}>
                {t("col_last_used")}
              </th>
              <th scope="col" className={th}>
                <span className="sr-only">{t("revoke")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.grantId} className="border-b border-border last:border-b-0">
                <td className={td}>
                  <span className="grid leading-tight">
                    <span className="font-semibold">{r.clientName}</span>
                    <span className="text-[0.75rem] text-muted-foreground">{r.redirectHost}</span>
                  </span>
                </td>
                {showUser ? <td className={td}>{r.userName}</td> : null}
                <td className={td}>{formatDateTime(r.connectedAt, locale, "short")}</td>
                <td className={td}>{r.lastUsedAt ? formatDateTime(r.lastUsedAt, locale, "short") : t("never_used")}</td>
                <td className={`${td} text-right`}>
                  <RevokeConnectionButton grantId={r.grantId} label={t("revoke")} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Surface>
  );
}
