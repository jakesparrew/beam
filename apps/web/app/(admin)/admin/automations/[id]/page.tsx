import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, AlertDescription, AlertTitle, Badge } from "@beam/ui";
import type { DpiaKey } from "@beam/core/ops";
import { formatDateTime } from "@beam/core/i18n";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale } from "@/lib/i18n";
import { isDpiaApproved } from "@/modules/ops/api";
import { automationLabels, canViewAutomations, getAutomation, listRuns, listSegmentOptions, listTemplateOptions } from "@/modules/automation/queries";
import { AutomationHeader, describeTrigger, StatTiles, triggerWords } from "@/modules/automation/ui/automation-table";
import { AutomationFlowchart } from "@/modules/automation/ui/flowchart";
import { fill } from "@/modules/automation/ui/outcome-badge";
import { RunLog } from "@/modules/automation/ui/run-log";
import { StatusControls } from "@/modules/automation/ui/status-controls";

const LABEL_PREFIXES = ["detail", "when", "builder", "controls", "status", "purpose", "editor", "outcome", "end_reason", "runs", "enrolments", "errors", "common", "list"] as const;

/**
 * `/admin/automations/[id]` (automation spec 5): status with Activate / Pause / Resume / Archive
 * and Enrol segment (`automations.publish`), the figures, the published steps as a flowchart that
 * starts with the trigger in plain words (each box opens the visual builder on that step), the
 * latest 20 runs (`persons.read`), the draft banners, the read-only DPIA and flag gate badges, and
 * the technical settings folded at the bottom. Activate is disabled with the reason while the DPIA gate
 * is closed (A-5a).
 */
export default async function AutomationPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff();
  if (!canViewAutomations(actor)) notFound();
  const { id } = await params;
  const db = await getAppDb();
  const detail = await getAutomation(db, { id });
  if (!detail) notFound();
  const locale = await adminLocale();
  const l = automationLabels(locale, LABEL_PREFIXES);
  const a = detail.automation;
  const canPublish = hasPermission(actor, "automations.publish");
  const canWrite = hasPermission(actor, "automations.write");
  const canSeePersons = hasPermission(actor, "persons.read");

  let dpia: { key: string; approved: boolean } | null = null;
  if (a.requiresDpia) {
    // A failing ops check shows the gate as closed; the action re-checks it anyway (A-5a).
    const approved = await isDpiaApproved(db, a.requiresDpia as DpiaKey).catch(() => false);
    dpia = { key: a.requiresDpia, approved };
  }
  const [segments, templates, runs] = await Promise.all([
    listSegmentOptions(db),
    listTemplateOptions(db),
    canSeePersons ? listRuns(db, { automationId: a.id, limit: 20 }) : Promise.resolve(null),
  ]);
  for (const x of templates) l[`template.${x.slug}`] = x.name;
  const segmentNames = Object.fromEntries(segments.map((s) => [s.id, s.name]));
  // A draft that was never published shows its draft steps.
  const definition = detail.currentVersion?.definition ?? detail.draftDefinition;

  const facts: [string, string][] = [
    ...(definition
      ? ([
          ["trigger", describeTrigger(definition, l, segmentNames)],
          ["anchor", definition.anchor === "enrolment" ? (l["detail.anchor_enrolment"] ?? "") : fill(l["detail.anchor_data"], { path: definition.anchor })],
          ["re_entry", definition.re_entry],
          ["exit_on", definition.exit_on.length ? definition.exit_on.map((e) => (typeof e === "string" ? e : e.event)).join(", ") : (l["detail.exit_none"] ?? "")],
        ] as [string, string][])
      : []),
    ["group", detail.group.isExclusive ? `${detail.group.name} (${l["list.exclusive"]})` : detail.group.name],
    ["kind", (a.isMarketing ? l["common.marketing"] : l["common.transactional"]) ?? ""],
    ["purpose", (a.purpose ? l[`purpose.${a.purpose}`] : l["common.none"]) ?? ""],
    ["priority", String(a.priority)],
    ["version", detail.currentVersion ? `v${detail.currentVersion.version} · ${fill(l["detail.published_at"], { date: formatDateTime(detail.currentVersion.publishedAt, locale) })}` : (l["list.no_version"] ?? "")],
    ["slug", a.slug],
  ];

  return (
    <div className="grid gap-5">
      <AutomationHeader
        id={a.id}
        name={a.name}
        status={a.status}
        current="overview"
        l={l}
        actions={
          canPublish ? (
            <StatusControls automationId={a.id} slug={a.slug} status={a.status} hasVersion={!!detail.currentVersion} dpia={dpia} segments={segments} labels={l} />
          ) : undefined
        }
      />

      {a.description ? <p className="max-w-3xl text-[0.875rem] text-muted-foreground">{a.description}</p> : null}

      {!detail.currentVersion ? (
        <Alert data-testid="draft-banner">
          <AlertTitle>{l["detail.draft_banner"]}</AlertTitle>
          <AlertDescription>
            {l["detail.draft_banner_body"]}{" "}
            <Link className="underline" href={`/admin/automations/${a.id}/builder`}>
              {l["detail.edit_draft"]}
            </Link>
          </AlertDescription>
        </Alert>
      ) : detail.draftDiffers ? (
        <Alert data-testid="draft-differs">
          <AlertDescription>
            {l["detail.draft_differs"]}{" "}
            <Link className="underline" href={`/admin/automations/${a.id}/builder`}>
              {l["detail.edit_draft"]}
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      {dpia || a.requiresFlag ? (
        <div className="flex flex-wrap items-center gap-2" aria-label={l["detail.gates"]}>
          {dpia ? (
            <Badge variant={dpia.approved ? "success" : "warning"} data-testid="dpia-badge">
              {`${fill(l["detail.dpia_badge"], { key: dpia.key })} (${dpia.approved ? l["detail.dpia_approved"] : l["detail.dpia_pending"]})`}
            </Badge>
          ) : null}
          {a.requiresFlag ? (
            <Badge variant="outline" data-testid="flag-badge">
              {fill(l["detail.flag_badge"], { flag: a.requiresFlag })}
            </Badge>
          ) : null}
        </div>
      ) : null}

      <StatTiles stats={detail.stats} l={l} />

      {definition ? (
        <AutomationFlowchart
          definition={definition}
          triggerText={triggerWords(definition.trigger, l, segmentNames)}
          l={l}
          builderHref={canWrite && a.status !== "archived" ? `/admin/automations/${a.id}/builder` : undefined}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{l["detail.no_steps"]}</p>
      )}

      {runs ? (
        <section aria-labelledby="automation-latest-runs" className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="automation-latest-runs" className="text-lg font-semibold">
              {l["detail.latest_runs"]}
            </h2>
            <Link className="text-sm underline-offset-2 hover:underline" href={`/admin/automations/${a.id}/runs`}>
              {l["detail.all_runs"]}
            </Link>
          </div>
          <RunLog rows={runs.rows} l={l} locale={locale} />
        </section>
      ) : null}

      <details className="text-[0.8125rem]" data-testid="automation-details">
        <summary className="w-fit cursor-pointer font-semibold text-muted-foreground hover:text-foreground">{l["detail.more"]}</summary>
        <dl className="grid gap-x-6 gap-y-1.5 pt-3 sm:grid-cols-[12rem_1fr]">
          {facts.map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">{l[`detail.${key}`]}</dt>
              <dd className="break-words" data-testid={key === "trigger" ? "trigger-summary" : undefined}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
