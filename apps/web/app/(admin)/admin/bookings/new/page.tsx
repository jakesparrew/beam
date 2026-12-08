import { hasPermission, requireStaff } from "@/lib/auth";
import { adminLocale, translator } from "@/lib/i18n";
import { BookingFlow } from "@/modules/booking/ui/booking-flow";
import { bookingFlowLabels } from "@/modules/booking/ui/booking-flow-labels";
import { PageHeader, Surface } from "@/modules/platform/ui/admin-kit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `/admin/bookings/new` (`bookings.write`, booking spec 5.1): the booking flow as a page, for a
 * link opened in a new tab. Inside the back-office the same links open it as a pop-up
 * (`BookingDialogHost`). `?personId=` and `?sessionId=` skip those steps.
 */
export default async function NewBookingPage({ searchParams }: { searchParams: Promise<{ personId?: string; sessionId?: string }> }) {
  const actor = await requireStaff({ permission: "bookings.write" });
  const locale = await adminLocale();
  const labels = bookingFlowLabels(translator(locale));
  const sp = await searchParams;
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-5">
      <PageHeader title={labels.title} />
      <Surface>
        <BookingFlow
          {...(sp.personId && UUID.test(sp.personId) ? { personId: sp.personId } : {})}
          {...(sp.sessionId && UUID.test(sp.sessionId) ? { sessionId: sp.sessionId } : {})}
          canOverride={hasPermission(actor, "bookings.override")}
          canAddClient={hasPermission(actor, "persons.write")}
          locale={locale}
          labels={labels}
        />
      </Surface>
    </div>
  );
}
