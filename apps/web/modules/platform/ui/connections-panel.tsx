import { formatDateTime, type Locale } from "@beam/core/i18n";
import type { ConnectionRow } from "../queries";
import { Surface, td, th } from "./admin-kit";
import { RevokeConnectionButton } from "./connection-buttons";

type Tr = (key: string, params?: Record<string, string | number>) => string;

/** The live connections of the Claude connector on `/admin/connect`; `showUser` adds the staff member column (everyone's). */
export function ConnectionsTable({ tr, locale, rows, showUser = false }: { tr: Tr; locale: Locale; rows: ConnectionRow[]; showUser?: boolean }) {
  const t = (k: string) => tr(`platform.connector.${k}`);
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
