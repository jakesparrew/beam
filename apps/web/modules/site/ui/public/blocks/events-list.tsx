/**
 * `events_list` block (rules 28, 30, 32): upcoming events from `booking.listPublicEvents` with
 * their seat band (never a count), a "Members only" badge, a link to the event page (or the
 * portal booking page) and paging with `?page=n`. R2 (scenario 3): a Lead Magnet event in its
 * lead window shows "Priority access for new guests until <date>" (Europe/Brussels), never a
 * count or a rank. Owner review (December 2026): each event is a card with its picture (or a
 * branded panel without one), the category, two lines of its description and "More info", a
 * native `<details>` that opens the whole text and the facts in the list itself.
 */
import { formatDate, formatDateTime, formatTime } from "@beam/core/i18n";
import type { AvailabilityBand } from "@beam/core/site";
import type { Locale } from "@beam/core/i18n";
import type { PublicEvent } from "@/modules/site/queries/public";
import { goldButtonClass, secondaryButtonClass, sectionHeadingClass, type BlockContext, type BlockOf, type Tr } from "../block-renderer";

/** One part of an instant in Europe/Brussels (month, day or weekday) for the calendar tile. */
const dateBit = (iso: string, locale: Locale, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", ...opts }).format(new Date(iso));

export function bandLabel(band: AvailabilityBand, tr: Tr): string {
  return band === "full" ? tr("site.blocks.events.full") : band === "few" ? tr("site.blocks.events.fewLeft") : tr("site.blocks.events.available");
}

/** Lucide paths, drawn inline so the site needs no icon package. */
const ICON = {
  clock: "M12 6v6l4 2 M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  pin: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  video: "m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11 M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
  sparkles: "M9.9 15.5A2 2 0 0 0 8.5 14.1L2.4 12.5a.5.5 0 0 1 0-1l6.1-1.6a2 2 0 0 0 1.4-1.4l1.6-6.1a.5.5 0 0 1 1 0l1.6 6.1a2 2 0 0 0 1.4 1.4l6.1 1.6a.5.5 0 0 1 0 1l-6.1 1.6a2 2 0 0 0-1.4 1.4l-1.6 6.1a.5.5 0 0 1-1 0z",
  chevron: "m6 9 6 6 6-6",
} as const;
function Icon({ name, className }: { name: keyof typeof ICON; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      {ICON[name].split(" M").map((d, i) => (
        <path key={i} d={i ? `M${d}` : d} />
      ))}
    </svg>
  );
}

/** One event as a card; the public webinars page shows its webinars with it too. */
export function EventCard({ e, ctx }: { e: PublicEvent; ctx: Pick<BlockContext, "tr" | "locale"> }) {
  const { tr, locale } = ctx;
  const full = e.band === "full";
  const online = e.category === "webinar";
  const category = e.categoryLabel || (e.category ? tr(`booking.eventCategory.${e.category}`) : null);
  const time = `${formatTime(e.startsAt, locale)} – ${formatTime(e.endsAt, locale)}`;
  const place = online ? tr("site.blocks.events.online") : e.location;
  return (
    <li className="group/card overflow-hidden rounded-[1.75rem] border border-border bg-card shadow-sm transition-shadow hover:shadow-lg sm:grid sm:grid-cols-[18rem_1fr]" data-event-card>
      <div className="relative h-48 overflow-hidden sm:h-full sm:min-h-56">
        {e.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- event artwork from /api/public/files
          <img src={e.imageUrl} alt="" className="absolute inset-0 size-full object-cover transition-transform duration-700 group-hover/card:scale-105" data-event-artwork />
        ) : (
          <div aria-hidden="true" className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_30%_25%,#3a4372_0%,#212842_55%,#171c30_100%)]">
            <Icon name={online ? "video" : "sparkles"} className="size-16 text-[#d1a64a]/70" />
          </div>
        )}
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
        <time dateTime={e.startsAt} className="absolute top-4 left-4 flex w-16 flex-col overflow-hidden rounded-2xl text-center shadow-lg" aria-hidden="true">
          <span className="bg-[#212842] py-0.5 text-[0.65rem] font-semibold tracking-[0.2em] text-[#d1a64a] uppercase">{dateBit(e.startsAt, locale, { month: "short" })}</span>
          <span className="font-display bg-[#fffaef] pt-1 text-3xl leading-none text-[#212842]">{dateBit(e.startsAt, locale, { day: "numeric" })}</span>
          <span className="bg-[#fffaef] pb-1.5 text-[0.65rem] text-[#6b6b6b] uppercase">{dateBit(e.startsAt, locale, { weekday: "short" })}</span>
        </time>
        {category ? (
          <span className="absolute bottom-4 left-4 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#212842] shadow">
            <Icon name={online ? "video" : "sparkles"} className="size-3.5 text-[#a0621e]" />
            {category}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3 p-5 sm:p-7">
        {e.isMemberOnly || e.band === "few" ? (
          <p className="flex flex-wrap gap-2 text-xs font-semibold">
            {e.isMemberOnly ? <span className="rounded-full bg-[#f4ead3] px-3 py-1 text-[#6b4a12]">{tr("site.blocks.events.membersOnly")}</span> : null}
            {e.band === "few" ? <span className="rounded-full bg-[#fdf1e4] px-3 py-1 text-[#a0621e]">{bandLabel(e.band, tr)}</span> : null}
          </p>
        ) : null}
        <h3 className="font-display text-2xl leading-tight text-foreground sm:text-[1.75rem]">
          <a href={e.href} className="hover:underline focus-visible:outline-2 focus-visible:outline-ring">
            {e.title}
          </a>
        </h3>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="sr-only">{formatDate(e.startsAt, locale, "full")}, </span>
          <span className="inline-flex items-center gap-1.5">
            <Icon name="clock" className="size-4 text-[#a0621e]" />
            {time}
          </span>
          {place ? (
            <span className="inline-flex items-center gap-1.5">
              <Icon name={online ? "video" : "pin"} className="size-4 text-[#a0621e]" />
              {place}
            </span>
          ) : null}
        </p>
        {e.description ? <p className="line-clamp-2 text-[0.95rem] leading-relaxed whitespace-pre-line text-foreground/80 group-has-[details[open]]/card:line-clamp-none">{e.description}</p> : null}
        {e.priorityUntil ? (
          <p className="text-sm" data-lead-window>
            {tr("site.blocks.events.priorityUntil", { date: formatDateTime(e.priorityUntil, locale, "long") })}
          </p>
        ) : null}
        <details className="group/more">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm font-semibold text-[#a0621e] select-none hover:underline [&::-webkit-details-marker]:hidden">
            <span className="group-open/more:hidden">{tr("site.blocks.events.moreInfo")}</span>
            <span className="hidden group-open/more:inline">{tr("site.blocks.events.lessInfo")}</span>
            <Icon name="chevron" className="size-4 transition-transform group-open/more:rotate-180" />
          </summary>
          <dl className="mt-3 grid gap-3 rounded-2xl bg-[#fffaef] p-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr("site.blocks.events.when")}</dt>
              <dd className="first-letter:uppercase">
                {formatDate(e.startsAt, locale, "full")}, {time}
              </dd>
            </div>
            {place ? (
              <div>
                <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr("site.blocks.events.where")}</dt>
                <dd>{place}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{tr("site.blocks.events.seats")}</dt>
              <dd>{bandLabel(e.band, tr)}</dd>
            </div>
          </dl>
        </details>
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
          <a href={e.href} data-band={e.band} className={full ? `${secondaryButtonClass} py-2.5 text-sm` : `${goldButtonClass} py-2.5`}>
            {full ? tr("site.blocks.events.joinWaitlist") : tr("site.blocks.events.register")}
          </a>
        </div>
      </div>
    </li>
  );
}

export function EventsListBlockView({ block, ctx }: { block: BlockOf<"events_list">; ctx: BlockContext }) {
  const { tr } = ctx;
  const list = ctx.data.events[block.id];
  const items = list?.items ?? [];
  const page = list?.page ?? 1;
  return (
    <div className="space-y-8">
      {block.heading ? <h2 className={sectionHeadingClass}>{block.heading}</h2> : null}
      {items.length === 0 ? (
        <p className="text-muted-foreground">{tr("site.blocks.events.empty")}</p>
      ) : (
        <ul className="grid gap-6">
          {items.map((e) => (
            <EventCard key={e.sessionId} e={e} ctx={ctx} />
          ))}
        </ul>
      )}
      {page > 1 || list?.hasMore ? (
        <nav className="flex justify-between text-sm" aria-label={block.heading ?? tr("site.blocks.events.more")}>
          {page > 1 ? <a href={`${ctx.data.pagePath}?page=${page - 1}`}>{tr("site.blocks.posts.newer")}</a> : <span />}
          {list?.hasMore ? <a href={`${ctx.data.pagePath}?page=${page + 1}`}>{tr("site.blocks.events.more")}</a> : null}
        </nav>
      ) : null}
    </div>
  );
}
