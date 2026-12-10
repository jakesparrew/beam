import { brusselsDate, brusselsTime } from "@beam/core/booking";
import { formatDateTime, type Locale } from "@beam/core/i18n";
import type { BroadcastChoice } from "@/modules/booking/ui/webinargeek-fields";
import { listBroadcastChoices } from "@/modules/webinar/server/webinargeek";

const local = (d: Date) => `${brusselsDate(d)}T${brusselsTime(d)}`;

/** The broadcasts of WebinarGeek as the event forms show them. */
export async function broadcastChoices(locale: Locale): Promise<BroadcastChoice[]> {
  return (await listBroadcastChoices(new Date())).map((b) => ({
    id: b.id,
    label: `${b.title} · ${formatDateTime(b.startsAt!, locale)}`,
    url: b.url,
    startsLocal: local(b.startsAt!),
    endsLocal: local(new Date(b.startsAt!.getTime() + (b.estimatedSec ?? 3600) * 1000)),
  }));
}
