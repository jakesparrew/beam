/**
 * The emails of an automation beside its flow (owner, December 2026): the mail of the selected
 * step as the client gets it, with sample details, its language, how it did so far and a link to
 * change it. The selection is in the address (`?step=`, `?lang=`), so a link opens the same mail.
 */
import Link from "next/link";
import { cn } from "@beam/ui";
import { isLocale, LOCALES, URL_SEGMENT, type Locale } from "@beam/core/i18n";
import type { DbOrTx } from "@beam/db";
import { getPreview, type MailStats } from "@/modules/email/queries";
import { MailFrame } from "@/modules/email/ui/mail-frame";
import { fill, type Labels } from "@/modules/automation/ui/outcome-badge";

export type AutomationMail = { stepKey: string; templateId: string; subject: string; stats: MailStats };

export async function MailPanel({ db, mails, selected, lang, locale, l, canEdit }: { db: DbOrTx; mails: AutomationMail[]; selected: AutomationMail; lang: string | undefined; locale: Locale; l: Labels; canEdit: boolean }) {
  const shown: Locale = isLocale(lang) ? lang : locale;
  const preview = await getPreview(db, { templateId: selected.templateId, use: "current", locale: shown }, { canReadPersons: false });
  const index = mails.indexOf(selected);
  const href = (key: string, language: Locale) => `?step=${encodeURIComponent(key)}${language === locale ? "" : `&lang=${language}`}`;
  const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const { sent, tracked, opened, clicked } = selected.stats;
  const step = "grid size-7 place-items-center rounded-md border border-border transition-colors hover:bg-[var(--bo-row-hover)]";
  return (
    <section className="grid min-w-0 content-start overflow-hidden lg:sticky lg:top-4 rounded-xl border border-border bg-card shadow-[var(--bo-shadow)]" data-testid="automation-mail" data-step={selected.stepKey}>
      <header className="grid gap-2 border-b border-border px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[0.75rem] text-muted-foreground">
          <span className="flex items-center gap-2">
            {fill(l["detail.mail_of"], { n: index + 1, total: mails.length })}
            {mails.length > 1 ? (
              <span className="flex gap-1 text-foreground">
                <Link scroll={false} aria-label={l["detail.mail_previous"]} className={step} href={href(mails[(index - 1 + mails.length) % mails.length]!.stepKey, shown) as never}>
                  ‹
                </Link>
                <Link scroll={false} aria-label={l["detail.mail_next"]} className={step} href={href(mails[(index + 1) % mails.length]!.stepKey, shown) as never}>
                  ›
                </Link>
              </span>
            ) : null}
          </span>
          <span className="flex items-center gap-3">
            <span className="flex rounded-lg bg-muted p-0.5 font-medium">
              {LOCALES.map((x) => (
                <Link key={x} scroll={false} aria-current={x === shown ? "true" : undefined} href={href(selected.stepKey, x) as never} className={cn("rounded-md px-2 py-0.5 uppercase", x === shown ? "bg-card text-foreground shadow-sm" : "hover:text-foreground")}>
                  {URL_SEGMENT[x]}
                </Link>
              ))}
            </span>
            {canEdit ? (
              <Link className="font-semibold text-foreground underline-offset-2 hover:underline" href={`/admin/templates/${selected.templateId}` as never}>
                {l["detail.mail_edit"]}
              </Link>
            ) : null}
          </span>
        </div>
        <h2 className="text-[1.0625rem] leading-snug font-semibold">{preview?.subject || selected.subject}</h2>
        <p className="text-[0.75rem] text-muted-foreground tabular-nums">
          {!sent ? l["detail.mail_not_sent"] : tracked ? fill(l["detail.mail_stats"], { sent, opened: pct.format(opened / tracked), clicked: pct.format(clicked / tracked) }) : fill(l["detail.mail_service"], { sent })}
        </p>
      </header>
      <div className="animate-in bg-muted/40 p-4 duration-300 fade-in-0" key={`${selected.stepKey}-${shown}`}>
        {preview?.html ? <MailFrame title={preview.subject} html={preview.html} /> : <p className="py-10 text-center text-[0.8125rem] text-muted-foreground">{l["detail.mail_missing"]}</p>}
      </div>
    </section>
  );
}
