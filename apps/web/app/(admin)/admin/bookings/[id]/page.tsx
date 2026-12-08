import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { NotFoundError, getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { BookingDetail } from "@/modules/booking/ui/booking-detail";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";
import { Surface } from "@/modules/platform/ui/admin-kit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `/admin/bookings/[id]` (`bookings.read`, booking spec 5.1): the booking card of the pop-up as a
 * page, for a new tab, a bookmark or a link in a mail.
 */
export default async function BookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff({ permission: "bookings.read" });
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const tr = translator(await adminLocale());
  const db = await getAppDb();
  const card = await BookingDetail({ db, actor, bookingId: id, now: new Date() }).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  return (
    <div className="grid max-w-3xl gap-4">
      <h1 className="sr-only">{tr("booking.card.title")}</h1>
      <BackLink href="/admin/bookings">{tr("booking.bookings.title")}</BackLink>
      <Surface>{card}</Surface>
    </div>
  );
}
