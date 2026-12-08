"use client";
/**
 * The results of a newsletter on `/admin/campaigns/[id]` (email spec rule 61, section 5), from
 * `v_campaign_stats` (the frozen snapshot when present, rule 62): sent, delivered, opened and
 * clicked and booked as bars; who booked after a click, each opening its booking; the revenue it brought (last click within 7 days) with who did not get it or
 * left; clicks per link; per language when there is more than one; bounces and complaints when
 * there are any; "Export CSV" (ids, statuses, open and click times).
 *
 * Also the package's other client controls: `ResendMessageButton` (message detail and the
 * person history; `persons.write`) and `CancelScheduledButton` (`email.send`).
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, Button, cn, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@beam/ui";
import { cancelScheduledMessage, exportCampaignReport, resendMessage } from "../actions";
import type { CampaignReport as Report } from "../queries";
import { formatCount } from "./KpiTiles";

export type Labels = Readonly<Record<string, string>>;

/** A label with `{name}` parameters filled; the key itself when missing. */
export const lab = (labels: Labels, key: string, params: Record<string, string | number> = {}): string =>
  (labels[key] ?? key).replace(/\{(\w+)\}/g, (_, p: string) => String(params[p] ?? `{${p}}`));

const errorText = (labels: Labels, error: { code: string; message?: string }) =>
  labels[`error_${error.message ?? ""}`] ?? labels[`error_${error.code}`] ?? lab(labels, "error_generic");

const card = "grid min-w-0 content-start gap-4 rounded-xl border border-border bg-card p-5 shadow-[var(--bo-shadow)]";
const heading = "text-[0.9375rem] font-semibold";
const BOOKINGS_SHOWN = 8;

/** One line of the results: what, how many, the share, and the bar of that share. */
function Bar({ id, label, value, share, width, title }: { id: string; label: string; value: string; share?: string; width: number; title?: string }) {
  return (
    <li className="grid gap-1.5" data-kpi={id} title={title}>
      <span className="flex items-baseline gap-2 text-[0.8125rem]">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="font-semibold tabular-nums" data-kpi-value>
          {value}
        </span>
        {share ? <span className="w-14 text-right text-muted-foreground tabular-nums">{share}</span> : null}
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-[var(--bo-track)]" aria-hidden="true">
        <span className="bar-fill block h-full rounded-full bg-[var(--bo-gold)]" style={{ width: `${Math.min(100, width)}%` }} />
      </span>
    </li>
  );
}

function Line({ id, label, value, bad = false }: { id: string; label: string; value: string; bad?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5" data-kpi={id}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("font-semibold tabular-nums", bad && "text-[var(--status-bad)]")} data-kpi-value>
        {value}
      </dd>
    </div>
  );
}

export function CampaignReport(props: { report: Report; locale: string; labels: Labels; localeNames: Readonly<Record<string, string>>; canExport: boolean }) {
  const { report: r, locale, labels } = props;
  const s = r.stats;
  const n = (v: number) => formatCount(locale, v);
  const part = (v: number, of: number) => (of ? (v / of) * 100 : 0);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const pct = (v: number, of: number) => (of ? percent.format(v / of) : "–");
  const rate = (v: number | null) => (v === null ? "–" : percent.format(v));
  const time = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", dateStyle: "short", timeStyle: "short" });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" });
  const skipped = Object.entries(r.skippedByReason).filter(([, v]) => v > 0);
  const topClicks = Math.max(1, ...r.clicksByLink.map((l) => l.uniqueClicks));
  const locales = r.byLocale.filter((l) => l.recipients > 0);

  return (
    <div className="grid gap-4" data-testid="campaign-report">
      <div className="grid gap-4 md:grid-cols-2">
        <section className={card}>
          <div className="flex items-center justify-between gap-3">
            <h2 className={heading}>{lab(labels, "results_title")}</h2>
            {props.canExport ? <ExportCsvButton campaignId={r.campaign.id} labels={labels} /> : null}
          </div>
          <ol className="grid gap-3.5">
            <Bar id="sent" label={lab(labels, "tile_sent")} value={n(s.sent)} share={pct(s.sent, s.recipients)} width={part(s.sent, s.recipients)} />
            <Bar id="delivered" label={lab(labels, "tile_delivered")} value={n(s.delivered)} share={pct(s.delivered, s.sent)} width={part(s.delivered, s.sent)} />
            <Bar
              id="unique_opens"
              label={lab(labels, "row_opened")}
              value={n(s.uniqueOpens)}
              share={rate(s.openRate)}
              width={(s.openRate ?? 0) * 100}
              title={s.privacyProxyOpens ? lab(labels, "tile_privacy_opens", { count: n(s.privacyProxyOpens) }) : undefined}
            />
            <Bar id="unique_clicks" label={lab(labels, "row_clicked")} value={n(s.uniqueClicks)} share={rate(s.clickRate)} width={(s.clickRate ?? 0) * 100} />
            <Bar id="booked" label={lab(labels, "row_booked")} value={n(r.bookedPersons)} share={pct(r.bookedPersons, s.uniqueClicks)} width={part(r.bookedPersons, s.uniqueClicks)} title={lab(labels, "bookings_hint", { days: 7 })} />
          </ol>
          {r.frozenAt ? <p className="text-[0.75rem] text-muted-foreground">{lab(labels, "frozen", { date: time.format(new Date(r.frozenAt)) })}</p> : null}
        </section>

        <section className={card}>
          <div className="grid gap-1" data-kpi="attributed_revenue">
            <h2 className={heading}>{lab(labels, "attribution_title")}</h2>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[1.75rem] leading-9 font-semibold tabular-nums" data-kpi-value>
                {money.format(r.attribution.revenueCents / 100)}
              </span>
              <span className="text-[0.8125rem] text-muted-foreground" title={lab(labels, "attribution_hint", { days: 7 })}>
                {lab(labels, "revenue_orders", { orders: n(r.attribution.orders), first: n(r.attribution.firstPurchases) })}
              </span>
            </p>
          </div>
          <dl className="divide-y divide-border border-t border-border text-[0.8125rem]">
            <Line id="recipients" label={lab(labels, "tile_recipients")} value={n(s.recipients)} />
            {skipped.map(([reason, count]) => (
              <Line key={reason} id={reason} label={`${lab(labels, "tile_skipped")}: ${lab(labels, `reason_${reason}`).toLowerCase()}`} value={n(count)} />
            ))}
            {r.campaign.status === "stopped" ? <Line id="not_sent_stopped" label={lab(labels, "tile_not_sent_stopped")} value={n(r.notSentStopped)} /> : null}
            <Line id="hard_bounced" label={lab(labels, "tile_hard_bounces")} value={n(s.hardBounced)} bad={s.hardBounced > 0} />
            {s.softBounced ? <Line id="soft_bounced" label={lab(labels, "tile_soft_bounces")} value={n(s.softBounced)} /> : null}
            <Line id="unsubscribed" label={lab(labels, "tile_unsubscribes")} value={n(s.unsubscribed)} />
            <Line id="complained" label={lab(labels, "tile_complaints")} value={n(s.complained)} bad={s.complained > 0} />
          </dl>
        </section>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className={card} data-testid="report-bookings">
          <h2 className="flex items-baseline justify-between gap-3 text-[0.9375rem] font-semibold" title={lab(labels, "bookings_hint", { days: 7 })}>
            {lab(labels, "bookings_title")}
            <span className="tabular-nums">{n(r.bookings.length)}</span>
          </h2>
          {r.bookings.length ? (
            <ul className="-mx-2 grid text-[0.8125rem]">
              {r.bookings.slice(0, BOOKINGS_SHOWN).map((b) => (
                <li key={b.bookingId}>
                  <Link href={`/admin/bookings/${b.bookingId}`} className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-[var(--bo-row-hover)]">
                    <span className="grid min-w-0 leading-snug">
                      <span className="truncate font-medium">{b.personName || lab(labels, `kind_${b.sessionKind}`)}</span>
                      {b.button ? <span className="truncate text-[0.75rem] text-muted-foreground">{lab(labels, "via_button", { button: b.button })}</span> : null}
                    </span>
                    <span className="shrink-0 text-right text-[0.75rem] text-muted-foreground tabular-nums">
                      {lab(labels, `kind_${b.sessionKind}`)} · {time.format(new Date(b.startsAt))}
                    </span>
                  </Link>
                </li>
              ))}
              {r.bookings.length > BOOKINGS_SHOWN ? <li className="px-2 pt-1.5 text-[0.75rem] text-muted-foreground">{lab(labels, "bookings_more", { count: n(r.bookings.length - BOOKINGS_SHOWN) })}</li> : null}
            </ul>
          ) : (
            <p className="text-[0.8125rem] text-muted-foreground">{lab(labels, "bookings_empty")}</p>
          )}
        </section>
        <section className={card}>
          <h2 className={heading}>{lab(labels, "links_title")}</h2>
          {r.clicksByLink.length ? (
            <ol className="grid gap-3.5" data-testid="report-links">
              {r.clicksByLink.map((l) => (
                <Bar key={l.linkIndex} id={`link_${l.linkIndex}`} label={l.name ?? l.url?.replace(/^https?:\/\/(www\.)?/, "") ?? "–"} title={l.url ?? undefined} value={n(l.uniqueClicks)} width={part(l.uniqueClicks, topClicks)} />
              ))}
            </ol>
          ) : (
            <p className="text-[0.8125rem] text-muted-foreground">{lab(labels, "links_empty")}</p>
          )}
        </section>
        {locales.length > 1 ? (
          <section className={card}>
            <h2 className={heading}>{lab(labels, "locales_title")}</h2>
            <ul className="grid gap-3.5" data-testid="report-locales">
              {locales.map((l) => (
                <Bar key={l.locale} id={`locale_${l.locale}`} label={props.localeNames[l.locale] ?? l.locale} value={lab(labels, "locale_opened", { opened: n(l.uniqueOpens), sent: n(l.sent) })} share={pct(l.uniqueOpens, l.delivered)} width={part(l.uniqueOpens, l.delivered)} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {r.bounces.length ? (
        <section className="grid gap-2">
          <h2 className={heading}>{lab(labels, "bounces_title")}</h2>
          <Table data-testid="report-bounces">
            <TableHeader>
              <TableRow>
                <TableHead>{lab(labels, "col_recipient")}</TableHead>
                <TableHead>{lab(labels, "col_type")}</TableHead>
                <TableHead>{lab(labels, "col_time")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.bounces.map((b) => (
                <TableRow key={b.emailMessageId}>
                  <TableCell>{b.email ?? "–"}</TableCell>
                  <TableCell>{lab(labels, `type_${b.kind}`)}</TableCell>
                  <TableCell>{b.at ? time.format(new Date(b.at)) : "–"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
    </div>
  );
}

export function ExportCsvButton(props: { campaignId: string; labels: Labels }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setError(null);
    const result = await exportCampaignReport({ campaignId: props.campaignId });
    setBusy(false);
    if (!result.ok) return setError(errorText(props.labels, result.error));
    const url = URL.createObjectURL(new Blob([result.data.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = result.data.filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="grid justify-items-end gap-1">
      <Button variant="outline" size="sm" onClick={() => void run()} disabled={busy} data-testid="report-export">
        {lab(props.labels, busy ? "exporting" : "export_csv")}
      </Button>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

/** Resend of a transactional message (`persons.write`); shows the outcome inline and refreshes. */
export function ResendMessageButton(props: { messageId: string; labels: Labels; size?: "sm" | "default" }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  async function run() {
    if (!window.confirm(lab(props.labels, "resend_confirm"))) return;
    setState("busy");
    setError(null);
    const result = await resendMessage({ messageId: props.messageId });
    if (!result.ok) {
      setState("idle");
      return setError(errorText(props.labels, result.error));
    }
    setState("done");
    router.refresh();
  }
  return (
    <span className="inline-grid gap-1">
      <Button variant="outline" size={props.size ?? "default"} onClick={() => void run()} disabled={state !== "idle"} data-testid="message-resend">
        {lab(props.labels, state === "done" ? "resend_done" : "resend")}
      </Button>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </span>
  );
}

/** Cancels a scheduled single message (rule 59, `email.send`). */
export function CancelScheduledButton(props: { messageId: string; labels: Labels }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setState("busy");
    setError(null);
    const result = await cancelScheduledMessage({ messageId: props.messageId });
    setState(result.ok ? "done" : "idle");
    if (!result.ok) return setError(errorText(props.labels, result.error));
    router.refresh();
  }
  return (
    <span className="inline-grid gap-1">
      <Button variant="outline" size="sm" onClick={() => void run()} disabled={state !== "idle"} data-testid="message-cancel">
        {lab(props.labels, state === "done" ? "cancel_done" : "cancel_scheduled")}
      </Button>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </span>
  );
}
