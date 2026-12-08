import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getAppDb, NotFoundError } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { SeriesCard } from "@/modules/booking/ui/series-card";
import { Surface } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

const ID = /^(new|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * `/admin/sessions/templates/[id]` and `/new?day=1..7` (`settings.write`, booking spec 5.1): one
 * time of the weekly planning on its own page; inside the back-office the link opens the pop-up.
 */
export default async function SeriesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ day?: string }> }) {
  await requireStaff({ permission: "settings.write" });
  const { id } = await params;
  if (!ID.test(id)) notFound();
  const { day } = await searchParams;
  const tr = translator(await adminLocale());
  const card = await SeriesCard({ db: await getAppDb(), id: id === "new" ? null : id, weekday: /^[1-7]$/.test(day ?? "") ? Number(day) : null, now: new Date() }).catch((e: unknown) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  return (
    <div className="grid max-w-2xl gap-4">
      <BackLink href="/admin/sessions/templates">{tr("booking.templates.title")}</BackLink>
      <Surface>{card}</Surface>
    </div>
  );
}
