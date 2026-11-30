/**
 * Audience tools of the Claude connector: the segment rule language, an estimate of who a rule
 * or a segment reaches, and saving a rule as a dynamic segment. Static segments (members picked
 * by hand) are person-level and stay in BEAM. Every count a rule defines follows the
 * small-audience rule of `shared.ts`.
 */
import { z } from "zod";
import {
  COMPARATORS_BY_TYPE,
  CONSENT_PURPOSES,
  SEGMENT_ARRAY_EVENT_KEYS,
  SEGMENT_EVENT_DATA_KEYS,
  SEGMENT_FIELDS,
  SEGMENT_MAX_DEPTH,
  SEGMENT_MAX_RULES,
  SEGMENT_NUMERIC_EVENT_KEYS,
  validateSegmentRule,
  type Comparator,
} from "@beam/core/crm";
import { MARKETING_PURPOSES } from "@beam/core/email";
import { lookupMessage, MESSAGES } from "@beam/core/i18n";
import { NotFoundError, ValidationError, type Ctx } from "@/lib/ctx";
import { archiveSegment, checkSegmentDefinition, getSegmentDetail, getSegmentRef, listTagKeys, saveSegment, segmentRuleAudienceSql } from "@/modules/crm/api";
import { getAudienceEstimate } from "@/modules/email/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, namesPerson, NONE, PERSON_ID_KEY, purposesOf, reachability, ruleCount, SMALL_AUDIENCE, SMALL_AUDIENCE_NOTE } from "./shared";

const MAX_EXCLUDED = 20;
const MAX_TAGS = 300;

const definition = z
  .record(z.string(), z.unknown())
  .describe('A segment rule in the format describe_segment_rules explains, for example { "op": "and", "rules": [{ "type": "field", "field": "status", "cmp": "eq", "value": "member" }] }.');
const excludeSegmentIds = z.array(z.uuid()).max(MAX_EXCLUDED).optional().describe("Segments whose members are left out (ids from list_segments).");
const name = z.string().trim().min(1).max(200);
const description = z.string().trim().max(1000);

/** What `value` holds per comparator. Typed by `Comparator`, so a new comparator needs its line here. */
const COMPARATOR_VALUES: Record<Comparator, string> = {
  eq: "one value: text, or a number for a number field",
  neq: "one value: text, or a number for a number field",
  in: "a list of 1 to 500 texts",
  not_in: "a list of 1 to 500 texts",
  is_null: "no value",
  is_not_null: "no value",
  gt: "a number",
  gte: "a number",
  lt: "a number",
  lte: "a number",
  between: "[low, high], two ascending numbers",
  before: "an ISO date or date-time",
  after: "an ISO date or date-time",
  within_last_days: "a number of days, 1 to 3650",
  more_than_days_ago: "a number of days, 1 to 3650",
  within_next_days: "a number of days, 1 to 3650",
  contains_any: "a list of 1 to 500 texts",
  contains_all: "a list of 1 to 500 texts",
  contains_none: "a list of 1 to 500 texts",
  is_true: "no value",
  is_false: "no value",
};

/** Throws the rule's problems by rule path, with where to read the format. A rule that names a person is not written here. */
function assertRule(rule: unknown): void {
  const checked = validateSegmentRule(rule);
  if (!checked.ok) throw new ValidationError("the rule definition is not valid; describe_segment_rules gives the format", checked.issues);
  if (namesPerson(rule)) throw new ValidationError("a rule written through the connector cannot name a person (owner_person_id); a staff member builds such a rule in BEAM", { definition: "names a person" });
}

/** Tag keys a rule names that do not exist: such a rule matches nobody, and a count under five would not say so. */
async function unknownTags(ctx: Ctx, rule: unknown): Promise<string[]> {
  const named = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "tag" && typeof n.tagKey === "string") named.add(n.tagKey);
    if (n.type === "field" && n.field === "tags" && Array.isArray(n.value)) for (const v of n.value) if (typeof v === "string") named.add(v);
    walk(n.rules ?? n.rule);
  };
  walk(rule);
  if (!named.size) return [];
  const known = new Set((await listTagKeys(ctx.tx)).map((t) => t.key));
  return [...named].filter((key) => !known.has(key)).map((key) => `No tag '${key}' exists (describe_segment_rules lists the tags): a rule on it matches nobody.`);
}

/** The member count of a saved rule, as far as the small-audience rule gives it. */
function memberCount(count: number | null) {
  if (count === null) return { memberCount: null, note: "The members are being counted in the background; read the count with get_segment in a minute." };
  return count < SMALL_AUDIENCE ? { memberCount: null, smallAudience: true, note: SMALL_AUDIENCE_NOTE } : { memberCount: ruleCount(count) };
}

const AFTER_SAVE = "estimate_audience with this segmentId shows how many members can be emailed per purpose; create_campaign_draft aims a campaign at it.";

/** A dynamic segment the connector may change: static and archived ones are refused with the reason. */
async function editableSegment(ctx: Ctx, segmentId: string) {
  const segment = await getSegmentDetail(ctx.tx, segmentId);
  if (!segment) throw new NotFoundError();
  if (segment.kind !== "dynamic") throw new ValidationError("this is a static segment: its members are picked by hand, so a staff member changes it in BEAM", { segmentId: beamLink.segment(segment.id) });
  return segment;
}

export const audienceTools: readonly McpTool[] = [
  defineTool({
    name: "describe_segment_rules",
    title: "Describe the segment rule language",
    description:
      "The language a dynamic segment's rule is written in: the rule shapes, every field with its type and allowed comparators, the event kinds with the data keys a rule may filter on, the tags that exist, the consent purposes and the limits. " +
      "Read it before writing a rule for estimate_audience, create_segment or update_segment, or to explain the definition get_segment returns. Returns the language only, never people.",
    input: NONE,
    permissions: ["persons.read"],
    access: "read",
    run: async (ctx) => {
      const tags = await listTagKeys(ctx.tx);
      return {
        shapes: {
          group: '{ "op": "and" | "or", "rules": [rule, ...] }. The top level is normally a group. { "op": "and", "rules": [] } matches everyone.',
          not: '{ "type": "not", "rule": rule }',
          field: '{ "type": "field", "field": <field>, "cmp": <comparator>, "value"?: <per comparator> }',
          tag: '{ "type": "tag", "tagKey": <tag key>, "has": true | false }',
          consent: '{ "type": "consent", "purpose": <purpose>, "granted": true | false }',
          in_segment: '{ "type": "in_segment", "segmentId": <segment id>, "negate"?: true }',
          event: '{ "type": "event", "kind": <event kind>, "mode"?: "live" | "replay" | "on_demand", "where"?: { <data key>: value }, "withinDays"?: 1-3650, "minCount"?: 1-1000 (default 1), "negate"?: true }. True when the person has at least minCount such events.',
        },
        limits: { maxRules: SEGMENT_MAX_RULES, maxDepth: SEGMENT_MAX_DEPTH, maxListValues: 500, maxExcludedSegments: MAX_EXCLUDED },
        fields: SEGMENT_FIELDS.map((f) => ({
          field: f.column,
          label: lookupMessage(MESSAGES, "en", f.label) ?? f.column,
          type: f.type,
          comparators: COMPARATORS_BY_TYPE[f.type],
          ...(f.options ? { values: f.options } : {}),
        })),
        comparatorValues: COMPARATOR_VALUES,
        consentPurposes: CONSENT_PURPOSES,
        tags: { total: tags.length, items: tags.slice(0, MAX_TAGS).map((t) => ({ key: t.key, name: t.name.en ?? t.name["nl-BE"] ?? t.key })), ...(tags.length > MAX_TAGS ? { cut: `Only the first ${MAX_TAGS} tags are listed.` } : {}) },
        events: Object.entries(SEGMENT_EVENT_DATA_KEYS).map(([kind, where]) => ({ kind, where: where.filter((key) => !PERSON_ID_KEY.test(key)) })),
        eventWhere: {
          values: "A data key takes a text or true/false, compared for equality.",
          numericKeys: SEGMENT_NUMERIC_EVENT_KEYS,
          numericValues: 'A numeric key takes a number or a range { "gte"?: n, "lte"?: n }.',
          listKeys: SEGMENT_ARRAY_EVENT_KEYS,
          listValues: "A list key is true when the list holds the given text.",
        },
        notes: [
          "Amounts are in euro cents (revenue_cents 5000 is 50 euro). Timestamps compare against the moment the segment is counted.",
          "package_product_ids holds product ids (search_content lists products). Ids of sessions and webinars in an event's 'where' also come from search_content.",
          "A rule can never name a person: no name, email, phone or customer number is a field.",
          "Erased and merged persons and persons whose processing is restricted are never in a segment.",
          "Being in a segment does not mean someone may be emailed: consent and suppressions are applied per marketing purpose. estimate_audience shows both numbers.",
        ],
        example: {
          op: "and",
          rules: [
            { type: "field", field: "status", cmp: "in", value: ["customer", "member"] },
            { type: "field", field: "last_visit_at", cmp: "more_than_days_ago", value: 60 },
            { type: "event", kind: "email.opened", withinDays: 90 },
            { type: "not", rule: { type: "field", field: "has_future_booking", cmp: "is_true" } },
          ],
        },
      };
    },
  }),

  defineTool({
    name: "estimate_audience",
    title: "Estimate an audience",
    description:
      "How many people a segment or an unsaved rule matches and how many of them can be emailed. Give either 'segmentId' (a saved segment) or 'definition' (a rule to try before saving), optionally with segments to exclude and one marketing purpose. " +
      "Per purpose it returns the people matched after exclusions ('total'), those who can be emailed ('reachable', split by language) and those who cannot, by reason (no consent, withdrawn, suppressed, no email, restricted, erased). " +
      `Counts only, never people. An audience of fewer than ${SMALL_AUDIENCE} people that a rule or an exclusion shapes gets no counts at all, so a rule cannot be used to find out about one person. Changes nothing.`,
    input: z.strictObject({
      segmentId: z.uuid().optional().describe("A saved segment (id from list_segments). Give this or 'definition', not both."),
      definition: definition.optional(),
      excludeSegmentIds,
      purpose: z.enum(MARKETING_PURPOSES).optional().describe("The kind of mail the audience would get; reachability depends on it. All purposes when left out."),
    }),
    permissions: ["persons.read"],
    access: "read",
    run: async (ctx, input) => {
      if ((input.segmentId === undefined) === (input.definition === undefined)) {
        throw new ValidationError("give either segmentId (a saved segment) or definition (a rule), not both and not neither", { segmentId: "exactly one of segmentId and definition" });
      }
      const exclude = [...new Set(input.excludeSegmentIds ?? [])];
      const segment = input.segmentId ? await getSegmentDetail(ctx.tx, input.segmentId) : null;
      if (input.segmentId && !segment) throw new NotFoundError();
      if (segment) {
        for (const id of exclude) if (!(await getSegmentRef(ctx.tx, id))) throw new ValidationError("an excluded segment does not exist", { excludeSegmentIds: `no segment ${id}; list_segments gives the ids` });
      } else {
        assertRule(input.definition);
        await checkSegmentDefinition(ctx.tx, { definition: input.definition, excludeSegmentIds: exclude });
      }
      const audience = segment ? { segmentId: segment.id, excludeSegmentIds: exclude } : { audience: segmentRuleAudienceSql(input.definition, exclude, ctx.now) };
      // A static segment as staff made it is given like get_segment gives it; anything a rule or an exclusion shapes is blurred when small.
      const blur = !segment || segment.kind === "dynamic" || exclude.length > 0;
      const rows = [];
      for (const purpose of purposesOf(input.purpose)) rows.push(reachability(purpose, await getAudienceEstimate(ctx.tx, { ...audience, purpose }), { blur }));
      return {
        source: segment ? "segment" : "rule",
        ...(segment ? { segment: { id: segment.id, name: segment.name, kind: segment.kind }, membersCountedAt: segment.lastCountedAt } : {}),
        excludedSegments: exclude.length,
        reachability: rows,
        ...(rows.some((r) => "smallAudience" in r) ? { note: SMALL_AUDIENCE_NOTE } : {}),
        ...(segment ? {} : { warnings: await unknownTags(ctx, input.definition) }),
      };
    },
  }),

  defineTool({
    name: "create_segment",
    title: "Create a dynamic segment",
    description:
      "Saves a rule as a new dynamic segment (an audience BEAM keeps up to date by itself) that campaigns can be aimed at. Try the rule with estimate_audience first. " +
      "Returns the new id, the member count (not given under " +
      `${SMALL_AUDIENCE} people) and the link to open it in BEAM. A rule that is not valid comes back with the path and reason of each problem. ` +
      "It cannot create a static segment (hand-picked members): a staff member does that in BEAM. It never returns members.",
    input: z.strictObject({
      name,
      description: description.optional().describe("What this audience is for, for colleagues."),
      definition,
      excludeSegmentIds,
    }),
    permissions: ["persons.read"],
    requires: ["email.write"],
    access: "write",
    run: async (ctx, input) => {
      assertRule(input.definition);
      const saved = await saveSegment(ctx, {
        name: input.name,
        ...(input.description ? { description: input.description } : {}),
        kind: "dynamic",
        definition: input.definition,
        excludeSegmentIds: input.excludeSegmentIds ?? [],
      });
      return { id: saved.id, name: input.name, kind: "dynamic", ...memberCount(saved.count), warnings: await unknownTags(ctx, input.definition), link: beamLink.segment(saved.id), next: AFTER_SAVE };
    },
  }),

  defineTool({
    name: "update_segment",
    title: "Change a dynamic segment",
    description:
      "Changes the name, description, rule or excluded segments of a dynamic segment; what is left out stays as it is. The members are recounted. " +
      "Campaigns and automations that use the segment follow the new rule, so check with list_campaigns before changing a segment someone else relies on. " +
      "Static segments (hand-picked members) and archived segments are refused. Returns the id, the member count (not given under " +
      `${SMALL_AUDIENCE} people) and the link; never members.`,
    input: z.strictObject({
      segmentId: z.uuid().describe("A dynamic segment's id from list_segments."),
      name: name.optional(),
      description: description.optional().describe("An empty text removes the description."),
      definition: definition.optional(),
      excludeSegmentIds,
    }),
    permissions: ["persons.read"],
    requires: ["email.write"],
    access: "write",
    run: async (ctx, input) => {
      const segment = await editableSegment(ctx, input.segmentId);
      if (input.definition) {
        assertRule(input.definition);
        // get_segment shows such a rule without the person, so a rule written back from it would silently widen the segment.
        if (namesPerson(segment.definition)) {
          throw new ValidationError("this segment's rule names a person, which the connector never shows, so its rule cannot be rewritten here; a staff member changes it in BEAM", { segmentId: beamLink.segment(segment.id) });
        }
      }
      const text = input.description ?? segment.description ?? "";
      const saved = await saveSegment(ctx, {
        id: segment.id,
        name: input.name ?? segment.name,
        ...(text ? { description: text } : {}),
        kind: "dynamic",
        definition: input.definition ?? segment.definition,
        excludeSegmentIds: input.excludeSegmentIds ?? segment.excludeSegmentIds,
      });
      return {
        id: saved.id,
        name: input.name ?? segment.name,
        kind: "dynamic",
        ...memberCount(saved.count),
        warnings: input.definition ? await unknownTags(ctx, input.definition) : [],
        link: beamLink.segment(saved.id),
        next: AFTER_SAVE,
      };
    },
  }),

  defineTool({
    name: "archive_segment",
    title: "Archive a dynamic segment",
    description:
      "Takes a dynamic segment out of use: it disappears from list_segments and from the pickers in BEAM. Nothing is deleted, but BEAM has no way to bring an archived segment back, so only archive a segment the staff member asked to retire. " +
      "Refused while a campaign that is not finished, an automation or another segment uses it, and for static segments.",
    input: z.strictObject({ segmentId: z.uuid().describe("A dynamic segment's id from list_segments.") }),
    permissions: ["persons.read"],
    requires: ["email.write"],
    access: "write",
    destructive: true,
    run: async (ctx, input) => {
      const segment = await editableSegment(ctx, input.segmentId);
      await archiveSegment(ctx, segment.id);
      return { id: segment.id, name: segment.name, isArchived: true };
    },
  }),
];
