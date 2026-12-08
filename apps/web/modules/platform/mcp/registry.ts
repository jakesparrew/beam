/**
 * The tool registry of the Claude connector. A tool is one `defineTool({ ... })` entry in one of
 * the tool files (`tools.ts` gathers them): a name, a title, a description written for a model, a
 * Zod input schema (sent as JSON Schema in `tools/list`), the staff permissions that open it and
 * whether it reads or writes.
 *
 * Three rules of the owner hold for every tool, now and later:
 * - Prepare only: no tool sends, schedules, publishes, switches on or cancels anything that
 *   reaches customers; books, moves or cancels a booking; touches a customer, an order, a payment,
 *   a credit, a voucher, a membership, a price, a VAT rate or an invoice; changes a user, a role or
 *   a setting; or deletes for good. A tool that changes data declares `access: "write"`, goes
 *   through the owning module's `api.ts` and stops at a draft a staff member finishes in BEAM. Two
 *   texts have no draft and change at once: an image's alt text and a product's description. The
 *   one mail a tool may cause is a test mail to the signed-in staff member's own address.
 * - No person-level data: a tool returns counts, breakdowns and authored content, never a
 *   customer's name, email, phone, id or a row about one person. Tool results enter AI context
 *   (rule 10). A count of fewer than `SMALL_AUDIENCE` people that a rule defines is not given.
 * - Acts as the staff member: the permissions are read from the role on each call, and every
 *   call is written to the audit trail (`protocol.ts`).
 *
 * `allow-list.test.ts` names every tool with its access and the module functions it may reach: a
 * new tool fails there until someone has held it against these rules.
 */
import { z } from "zod";
import { actorHasPermission, type Actor, type Ctx } from "@/lib/ctx";
import type { Permission } from "@/registry/types.generated";

export type McpTool<I extends z.ZodType = z.ZodType> = {
  /** Unique, at most 64 characters of `A-Z a-z 0-9 _ - .` (the limit Claude sets). */
  name: string;
  title: string;
  /** For the model: what it does, when to use it, what comes back, what it cannot do. */
  description: string;
  input: I;
  /** The staff member needs one of these, read from the role on each request. Empty: every connected staff member. */
  permissions: readonly Permission[];
  /** And every one of these (a write to something only some roles may read). */
  requires?: readonly Permission[];
  /** `read` changes nothing. `write` prepares or changes data inside BEAM. */
  access: "read" | "write";
  /** A write that takes something away which a staff member cannot bring back in BEAM. Clients ask before they call it. */
  destructive?: boolean;
  /** The tool reaches outside BEAM (a mail leaves, to the staff member). */
  openWorld?: boolean;
  /** Runs in one transaction as the staff member, over the connection `grantId`; the returned value must be JSON. */
  run: (ctx: Ctx, input: z.output<I>, call: { grantId: string }) => Promise<unknown>;
};

export const defineTool = <I extends z.ZodType>(tool: McpTool<I>): McpTool => tool;

/** `tools/list` shows a tool, and `tools/call` runs it, only for a staff member this holds for. */
export const mayUse = (actor: Actor, tool: McpTool): boolean =>
  (tool.permissions.length === 0 || tool.permissions.some((p) => actorHasPermission(actor, p))) && (tool.requires ?? []).every((p) => actorHasPermission(actor, p));

/** A tool result larger than this is refused with a hint to ask for less: well under the 25,000 tokens a client accepts. */
export const MAX_RESULT_CHARS = 60_000;

/** The tool as `tools/list` returns it. Claude asks for a title and one of the two hints on every tool. */
export function describeTool(tool: McpTool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: z.toJSONSchema(tool.input, { io: "input" }),
    annotations: { title: tool.title, readOnlyHint: tool.access === "read", destructiveHint: tool.destructive === true, openWorldHint: tool.openWorld === true },
  };
}
