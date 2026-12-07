import { EMPTY_SEGMENT_RULE } from "@beam/core/crm";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, softTranslator, translator } from "@/lib/i18n";
import { listSegments, listTags } from "@/modules/crm/queries";
import { segmentBuilderLabels } from "@/modules/crm/segments/queries";
import { SEGMENT_STARTERS, STARTER_KEYS } from "@/modules/crm/segments/starters";
import { SegmentBuilder } from "@/modules/crm/ui/segment-builder";
import { PageHeader } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

/** `/admin/segments/new` (`persons.read`; saving needs `email.write`), crm spec 5.1; `?start=` fills in a ready-made audience. */
export default async function NewSegmentPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const actor = await requireStaff({ permission: "persons.read" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const db = await getAppDb();
  const { start } = await searchParams;
  const starter = STARTER_KEYS.find((k) => k === start);
  const [segments, tags] = await Promise.all([listSegments(db, { includeArchived: false }), listTags(db)]);
  const labels = segmentBuilderLabels(
    tr,
    softTranslator(locale),
    tags.map((t) => ({ value: t.key, label: t.name[locale] ?? t.key })),
  );
  return (
    <div className="grid gap-4">
      <BackLink href="/admin/segments">{tr("crm.segments.list.title")}</BackLink>
      <PageHeader title={tr("crm.segments.builder.title_new")} />
      <SegmentBuilder
        initial={{
          name: starter ? tr(`crm.segments.starters.${starter}.name`) : "",
          description: "",
          kind: "dynamic",
          definition: starter ? SEGMENT_STARTERS[starter] : EMPTY_SEGMENT_RULE,
          excludeSegmentIds: [],
        }}
        segments={segments.map((s) => ({ value: s.id, label: s.name }))}
        canEdit={hasPermission(actor, "email.write")}
        labels={labels}
      />
    </div>
  );
}
