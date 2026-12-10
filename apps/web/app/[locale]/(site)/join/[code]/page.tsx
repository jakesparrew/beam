import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { URL_SEGMENT, formatDateTime, localeFromSegment, pick } from "@beam/core/i18n";
import { buttonVariants } from "@beam/ui";
import { getAppDb } from "@/lib/ctx";
import { translator } from "@/lib/i18n";
import { getWebinarJoin } from "@/modules/booking/queries";

export const dynamic = "force-dynamic";
/** The code is in the address: no referrer, never indexed. */
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

/**
 * `/[locale]/join/[code]`: the one link to a WebinarGeek webinar in every mail and calendar, made of
 * the seat's check-in code. It opens the personal watch link, so a link that WebinarGeek gives later
 * or that changes never needs a new mail. Without a link yet it says when the webinar starts.
 */
export default async function JoinPage({ params }: { params: Promise<{ locale: string; code: string }> }) {
  const { locale: seg, code } = await params;
  const locale = localeFromSegment(seg);
  if (!locale) notFound();
  const seat = await getWebinarJoin(await getAppDb(), code);
  if (!seat) notFound();
  if (seat.state === "open" && seat.url) redirect(seat.url as Route);
  const tr = translator(locale);
  return (
    <section aria-labelledby="join-title" className="mx-auto max-w-xl space-y-4 px-4 py-16 text-center">
      <p className="text-sm text-muted-foreground">{formatDateTime(seat.startsAt, locale, "full")}</p>
      <h1 id="join-title" className="text-3xl font-semibold">
        {pick(seat.title, locale, "session title")}
      </h1>
      <p>{tr(seat.state === "open" ? "booking.join.soon" : "booking.join.cancelled")}</p>
      <Link href={`/${URL_SEGMENT[locale]}/events` as Route} className={buttonVariants({ variant: "outline" })}>
        {tr("booking.join.all_events")}
      </Link>
    </section>
  );
}
