/**
 * One client as a small card in the back-office pop-up (owner, December 2026): who it is, how to
 * reach them, their credits and visits, and the last things that happened. A link to the profile
 * that ends in `?card` opens it on top of the page; the full profile is one click further.
 */
import type { Route } from "next";
import Link from "next/link";
import type { ReactElement } from "react";
import { buttonVariants } from "@beam/ui";
import type { DbOrTx } from "@beam/db";
import { normalisePhone } from "@beam/core/crm";
import { formatDateTime, formatMoney } from "@beam/core/i18n";
import { hasPermission } from "@/lib/auth";
import { NotFoundError, type Actor } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getPersonBookingSummary } from "@/modules/booking/api";
import { getPersonCreditSummary } from "@/modules/credits/api";
import { getPerson360 } from "../person360/queries";
import { getTimeline, toTimelineRows } from "../timeline/queries";
import { PersonAvatar, StatusPill } from "./kit";
import { ActivityList, ContactLinks } from "./person-360/profile";

export async function PersonCard({ db, actor, personId }: { db: DbOrTx; actor: Extract<Actor, { kind: "staff" }>; personId: string }): Promise<ReactElement> {
  const data = await getPerson360(db, personId);
  if (!data) throw new NotFoundError("person_not_found");
  if (data.redirectTo && data.redirectTo !== personId) return PersonCard({ db, actor, personId: data.redirectTo });
  const { person, status } = data;
  const locale = await adminLocale();
  const tr = translator(locale);
  const h = (k: string, p?: Record<string, string>) => tr(`crm.person360.header.${k}`, p);
  const inbox = (k: string) => tr(`crm.inbox.person.${k}`);
  const canMail = hasPermission(actor, "persons.write") && !person.erasedAt && !!person.email;
  const [credits, visits, recent] = await Promise.all([
    getPersonCreditSummary(db, person.id),
    getPersonBookingSummary(db, person.id),
    getTimeline(db, { personId: person.id, limit: 5 }).then((page) => toTimelineRows(db, page.items, locale)),
  ]);
  const left = credits.byKind.filter((c) => c.remainingUnits > 0);
  const facts = [
    [inbox("next_booking"), visits.nextBookingAt ? formatDateTime(visits.nextBookingAt, locale, "short") : inbox("no_booking")],
    [inbox("credits"), left.length ? left.map((c) => (c.kind === "euro" ? formatMoney(c.remainingUnits, locale) : `${c.remainingUnits} × ${tr(`credits.enum.kind.${c.kind}`).toLowerCase()}`)).join(", ") : inbox("no_credits")],
    [inbox("visits"), String(visits.attended)],
  ] as const;

  return (
    <div className="grid gap-4" data-testid="person-card">
      <header className="flex items-center gap-4 pr-6">
        <PersonAvatar id={person.id} name={person.name} className="size-12" />
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="min-w-0 text-[1.125rem] leading-tight font-semibold">{person.name || "–"}</h2>
            <StatusPill tone={status.status === "member" ? "ok" : status.status === "lead" ? "info" : "muted"}>{tr(`crm.enums.person_status.${status.status}`)}</StatusPill>
            {data.reception.isMinor ? <StatusPill tone="warn">{h("minor")}</StatusPill> : null}
          </div>
          <p className="text-[0.8125rem] [overflow-wrap:anywhere] text-muted-foreground">{[person.email, person.phone].filter(Boolean).join(" · ") || h("customer_number", { customerNumber: person.customerNumber })}</p>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {hasPermission(actor, "bookings.write") && !person.erasedAt ? (
          <Link href={`/admin/bookings/new?personId=${person.id}` as Route} className={buttonVariants({ size: "sm" })}>
            {tr("crm.person360.actions.book_short")}
          </Link>
        ) : null}
        {canMail ? (
          <Link href={`/admin/inbox?mail=${person.id}` as Route} className={buttonVariants({ size: "sm", variant: "outline" })}>
            {tr("crm.person360.actions.mail")}
          </Link>
        ) : null}
        <ContactLinks email={null} phone={person.phone} whatsapp={normalisePhone(person.phone)?.slice(1) ?? null} labels={{ email: h("contact_email"), call: h("contact_call"), whatsapp: h("contact_whatsapp") }} />
        <Link href={`/admin/persons/${person.id}` as Route} className="ml-auto text-[0.8125rem] font-semibold text-[var(--status-gold)] hover:underline">
          {inbox("full_profile")} →
        </Link>
      </div>

      <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 text-[0.8125rem] sm:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label} className="grid content-start gap-0.5">
            <dt className="text-[0.75rem] text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <h3 className="border-b border-border px-5 py-2.5 text-[0.8125rem] font-semibold">{tr("crm.person360.overview.recent")}</h3>
        <ActivityList rows={recent.map((r) => ({ id: r.id, occurredAt: r.occurredAt, time: r.timeLabel, category: r.categoryLabel, summary: r.summary, detail: r.detail, href: r.href }))} empty={tr("crm.person360.overview.recent_empty")} />
      </section>
    </div>
  );
}
