/**
 * One email (email spec section 5), shown in the back-office pop-up and on
 * `/admin/email/messages/[id]` (`email.write`): who it went to, how far it got, the mail itself
 * (the copy kept outside production) and the technical details. Send again for transactional mails
 * (`persons.write`); cancel for a scheduled single message (`email.send`, rule 59).
 */
import Link from "next/link";
import type { ReactElement } from "react";
import { Badge, NavIcon, buttonVariants, cn } from "@beam/ui";
import type { DbOrTx } from "@beam/db";
import { formatDateTime } from "@beam/core/i18n";
import { hasPermission } from "@/lib/auth";
import { NotFoundError, type Actor } from "@/lib/ctx";
import { adminLocale } from "@/lib/i18n";
import { catalogueSection, getMessage } from "../queries";
import { CancelScheduledButton, ResendMessageButton } from "./CampaignReport";
import { MailFrame } from "./mail-frame";

const BAD = new Set(["bounced", "complained", "failed"]);

export async function MessageCard({ db, actor, messageId }: { db: DbOrTx; actor: Extract<Actor, { kind: "staff" }>; messageId: string }): Promise<ReactElement> {
  const canRead = hasPermission(actor, "persons.read");
  const detail = await getMessage(db, messageId, { unmasked: canRead });
  if (!detail) throw new NotFoundError("email_message_not_found");
  const locale = await adminLocale();
  const labels = catalogueSection(locale, "email.messages");
  const t = (key: string) => labels[key] ?? key;
  const m = detail.message;
  const scheduled = m.status === "queued" && !!m.sendAt && m.sendAt > detail.loadedAt;

  // Opens and clicks are measured for newsletters and automations only.
  const steps: Array<{ key: string; label: string; at: Date | null; bad?: boolean }> = [
    { key: "queued", label: t(m.sendAt ? "field_send_at" : "field_queued_at"), at: m.sendAt ?? m.queuedAt },
    { key: "sent", label: t("event_sent"), at: m.sentAt },
    ...(BAD.has(m.status) && !m.deliveredAt ? [] : [{ key: "delivered", label: t("event_delivered"), at: m.deliveredAt }]),
    ...(BAD.has(m.status) ? [{ key: m.status, label: t(`status_${m.status}`), at: m.bouncedAt ?? m.complainedAt ?? m.updatedAt, bad: true }] : []),
    ...(!BAD.has(m.status) && (m.kind === "campaign" || m.kind === "automation")
      ? [
          { key: "opened", label: t("event_opened"), at: m.openedAt },
          { key: "clicked", label: t("event_clicked"), at: m.clickedAt },
        ]
      : []),
  ];
  const facts: Array<[string, string | null]> = [
    ["field_template", detail.templateSlug],
    ["field_kind", t(`kind_${m.kind}`)],
    ["field_campaign", detail.campaignName],
    ["field_locale", m.locale],
    ["field_from_domain", m.fromDomain],
    ["field_attempt", String(m.attempt)],
    ["field_error", m.error],
    ["field_resend_id", m.resendId],
    ["field_idempotency_key", m.idempotencyKey],
  ];

  return (
    <div className="grid gap-5" data-testid="email-message" data-status={m.status}>
      <header className="flex items-start gap-4 pr-6">
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#f7eedc] text-[#8a5a14]">
          <NavIcon icon="mail" className="size-5" />
        </span>
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="min-w-0 text-[1.125rem] leading-tight font-semibold">{(canRead && m.subject) || detail.campaignName || detail.templateSlug || t("detail_title")}</h2>
            <Badge variant={BAD.has(m.status) ? "destructive" : "secondary"}>{t(`status_${m.status}`)}</Badge>
            {m.bounceType ? <Badge variant="outline">{t(`bounce_${m.bounceType}`)}</Badge> : null}
          </div>
          <p className="text-[0.8125rem] break-words text-muted-foreground">
            {t("field_to")}: {m.email ?? "–"}
          </p>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-2 empty:hidden">
        {detail.canResend && hasPermission(actor, "persons.write") ? <ResendMessageButton messageId={m.id} labels={labels} size="sm" /> : null}
        {scheduled && hasPermission(actor, "email.send") ? <CancelScheduledButton messageId={m.id} labels={labels} /> : null}
        {m.personId && canRead ? (
          <Link href={`/admin/persons/${m.personId}?card`} className={buttonVariants({ size: "sm", variant: "outline" })}>
            {t("open_person")}
          </Link>
        ) : null}
      </div>

      <ol className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:auto-cols-fr sm:grid-flow-col" aria-label={t("events_title")} data-testid="message-events">
        {steps.map((s) => (
          <li key={s.key} data-event={s.key} className="flex items-start gap-2 text-[0.8125rem]">
            <span aria-hidden="true" className={cn("mt-1 size-2.5 shrink-0 rounded-full", s.bad ? "bg-[var(--status-bad)]" : s.at ? "bg-[var(--status-ok)]" : "border border-border")} />
            <span className="grid min-w-0">
              <span className={cn("font-medium", !s.at && "text-muted-foreground")}>{s.label}</span>
              <span className="text-[0.75rem] text-muted-foreground tabular-nums">{s.at ? formatDateTime(s.at, locale) : "–"}</span>
            </span>
          </li>
        ))}
      </ol>

      {detail.html ? <MailFrame title={t("rendered_title")} html={detail.html} /> : <p className="text-[0.8125rem] text-muted-foreground">{t("rendered_unavailable")}</p>}

      <details className="group text-[0.8125rem]">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          {t("details")}
          <NavIcon icon="chevron-right" className="size-4 transition-transform group-open:rotate-90" />
        </summary>
        <dl className="grid gap-x-6 gap-y-1 pt-3 sm:grid-cols-[10rem_1fr]">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{t(k)}</dt>
                <dd className="break-all">{v}</dd>
              </div>
            ))}
        </dl>
        {detail.events.length ? (
          <ol className="grid gap-1 pt-3">
            {detail.events.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground tabular-nums">{formatDateTime(e.occurredAt, locale)}</span>
                <span>{t(`event_${e.type}`)}</span>
                <span className="break-all text-muted-foreground">{e.url ?? e.reason}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </details>
    </div>
  );
}
