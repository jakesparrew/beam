"use client";
/**
 * The read-only flowchart of a definition on `/admin/automations/[id]` (owner's review, section
 * 10: "present automations visually as flowcharts"). The trigger sits at the top, every step is a
 * box joined by arrows: delays as dashed boxes, conditions and branches in amber with their "Yes"
 * and "No" lanes side by side, actions with the builder's colour per block. With `builderHref`,
 * every box links to the visual builder with that step selected (`?step=<key>`), where it is
 * edited; with `selectedMail`, an email step shows its mail beside the flow instead. Pure HTML and CSS over `definitionToGraph`; every string arrives through `l`.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { definitionToGraph, type BranchLane, type BuilderNode, type Definition } from "@beam/core/automation";
import { describeAt, duration } from "./automation-table";
import { ACCENT, blockOf, blockSummary } from "./builder/block";
import { fill, type Labels } from "./outcome-badge";

type Ctx = { l: Labels; locale: string; href?: (stepKey?: string) => string; selectedMail?: string };

const LANE_COLOUR = {
  then: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
  else: "bg-rose-100 text-rose-900 dark:bg-rose-900/40 dark:text-rose-100",
} as const;

/** A vertical connector with an arrowhead. */
function Arrow({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center" aria-hidden={label ? undefined : true}>
      <span className="h-4 w-px bg-border" />
      {label ? <span className="rounded-full border bg-background px-2 text-xs font-medium text-muted-foreground">{label}</span> : null}
      <span className={label ? "h-3 w-px bg-border" : "hidden"} />
      <svg width="10" height="6" viewBox="0 0 10 6" className="fill-border" aria-hidden="true">
        <path d="M0 0 L10 0 L5 6 Z" />
      </svg>
    </div>
  );
}

/** A box; a link to the builder when the viewer may edit. */
function Box({ children, className, stepKey, ctx, testId, isMail = false }: { children: ReactNode; className: string; stepKey?: string; ctx: Ctx; testId: string; isMail?: boolean }) {
  const cls = `block w-full max-w-sm rounded-lg border bg-card px-3.5 py-2.5 text-left text-[0.8125rem] leading-snug transition-shadow ${className}`;
  if (isMail && ctx.selectedMail && stepKey) {
    const on = stepKey === ctx.selectedMail;
    return (
      <Link
        href={`?step=${encodeURIComponent(stepKey)}` as never}
        scroll={false}
        aria-current={on ? "true" : undefined}
        className={`${cls} outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "ring-2 ring-[var(--bo-gold)]" : "hover:ring-2 hover:ring-primary/30"}`}
        data-testid={testId}
      >
        {children}
      </Link>
    );
  }
  if (!ctx.href) return <div className={cls} data-testid={testId}>{children}</div>;
  return (
    <Link href={ctx.href(stepKey) as never} className={`${cls} outline-none hover:ring-2 hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-ring`} data-testid={testId}>
      {children}
    </Link>
  );
}

function Terminal({ text }: { text: string }) {
  return <span className="rounded-full border border-dashed px-3 py-1 text-xs text-muted-foreground">{text}</span>;
}

function NodeBox({ node, ctx }: { node: BuilderNode; ctx: Ctx }) {
  const { l } = ctx;
  const block = blockOf(node);
  const isDelay = block === "delay";
  const isMail = node.step.type === "email";
  const summary = node.step.type === "wait" ? duration(node.step.minutes, ctx.locale) : blockSummary(node, l);
  const at = node.step.at ? describeAt(node.step.at, l, ctx.locale) : "";
  const isQuestion = node.kind !== "step";
  return (
    <Box
      ctx={ctx}
      stepKey={node.step.key}
      testId={`flow-step-${node.step.key}`}
      isMail={isMail}
      className={isDelay ? "border-dashed bg-muted/30" : isQuestion ? "border-amber-500 bg-amber-50 dark:bg-amber-950/30" : `border-l-4 ${ACCENT[block]}`}
    >
      {/* A mail is known by its subject, a wait by how long: the kind of step is the small line. */}
      <span className="block text-[0.6875rem] font-medium text-muted-foreground">{[l[`builder.block.${block}`] ?? block, at].filter(Boolean).join(" · ")}</span>
      {summary ? <span className="block font-semibold">{isQuestion ? `${summary}?` : summary}</span> : null}
    </Box>
  );
}

function LaneEnd({ lane, ctx }: { lane: BranchLane; ctx: Ctx }) {
  if (lane.blocks.length) return null;
  if (lane.end) return <Terminal text={ctx.l["builder.lane_end"] ?? ""} />;
  if (lane.goto) return <Terminal text={fill(ctx.l["builder.lane_goto"], { key: lane.goto })} />;
  return <Terminal text={ctx.l["builder.lane_continue"] ?? ""} />;
}

function Flow({ blocks, ctx }: { blocks: BuilderNode[]; ctx: Ctx }) {
  return (
    <>
      {blocks.map((node) => (
        <div key={node.id} className="flex w-full flex-col items-center">
          <Arrow />
          <NodeBox node={node} ctx={ctx} />
          {node.kind === "condition" ? (
            <div className="flex w-full max-w-sm justify-end pt-1">
              <span className="text-xs text-muted-foreground">{`${ctx.l["builder.lane_else"]}: ${ctx.l["builder.lane_end"]}`}</span>
            </div>
          ) : null}
          {node.kind === "branch" ? (
            <div className="grid w-full grid-cols-2 gap-3 border-t border-border pt-1" data-testid={`flow-branch-${node.step.key}`}>
              {(["then", "else"] as const).map((lane) => (
                <div key={lane} className="flex flex-col items-center rounded-md bg-muted/20 pb-2" data-lane={lane}>
                  <span className={`mt-1 rounded-full px-2 text-xs font-semibold ${LANE_COLOUR[lane]}`}>{ctx.l[`builder.lane_${lane}`]}</span>
                  <Flow blocks={node[lane].blocks} ctx={ctx} />
                  {node[lane].blocks.length === 0 ? <Arrow /> : null}
                  <LaneEnd lane={node[lane]} ctx={ctx} />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </>
  );
}

export function AutomationFlowchart({ definition, triggerText, l, locale = "nl-BE", builderHref, selectedMail }: { definition: Definition; triggerText: string; l: Labels; locale?: string; builderHref?: string; selectedMail?: string }) {
  const graph = definitionToGraph(definition);
  const ctx: Ctx = { l, locale, selectedMail, href: builderHref ? (key) => (key ? `${builderHref}?step=${encodeURIComponent(key)}` : builderHref) : undefined };
  return (
    <figure className="grid content-start gap-2" aria-label={l["detail.flow_title"]} data-testid="automation-flowchart">
      <div className="flex flex-col items-center overflow-x-auto rounded-xl border border-border bg-card p-5 shadow-[var(--bo-shadow)]">
        <Box ctx={ctx} testId="flow-trigger" className="border-primary bg-primary! text-primary-foreground">
          <span className="block text-[0.6875rem] font-medium opacity-70">{l["detail.flow_when"]}</span>
          <span className="block font-semibold">{triggerText}</span>
        </Box>
        <Flow blocks={graph.blocks} ctx={ctx} />
        <Arrow />
        <Terminal text={l["detail.flow_end"] ?? ""} />
      </div>
      {builderHref ? <figcaption className="text-xs text-muted-foreground">{l[selectedMail ? "detail.flow_hint_mail" : "detail.flow_hint"]}</figcaption> : null}
    </figure>
  );
}
