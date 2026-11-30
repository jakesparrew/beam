/**
 * The tool registry of the Claude connector. A tool is one `defineTool({ ... })` entry in
 * `tools.ts`: a name, a title, a description written for a model, a Zod input schema (sent as
 * JSON Schema in `tools/list`), the staff permissions that open it and whether it reads or writes.
 *
 * Two rules of the owner hold for every tool, now and later:
 * - Prepare only: no tool sends, schedules or publishes anything to customers. A tool that
 *   changes data declares `access: "write"` and goes through the owning module's `api.ts`.
 * - No person-level data: a tool returns counts, breakdowns and content, never a customer's
 *   name, email, phone or a row about one person. Tool results enter AI context (rule 10).
 */
import { z } from "zod";
import { actorHasPermission, type Actor, type Ctx } from "@/lib/ctx";
import type { Permission } from "@/registry/types.generated";

export type McpTool<I extends z.ZodType = z.ZodType> = {
  /** Unique, at most 64 characters of `A-Z a-z 0-9 _ - .` (the limit Claude sets). */
  name: string;
  title: string;
  /** For the model: what comes back, when to use it, what it never returns. */
  description: string;
  input: I;
  /** The staff member needs one of these, read from the role on each request. Empty: every connected staff member. */
  permissions: readonly Permission[];
  /** `read` changes nothing. `write` prepares or changes data inside BEAM. */
  access: "read" | "write";
  /** Runs in one transaction as the staff member; the returned value must be JSON. */
  run: (ctx: Ctx, input: z.output<I>) => Promise<unknown>;
};

export const defineTool = <I extends z.ZodType>(tool: McpTool<I>): McpTool => tool as unknown as McpTool;

/** `tools/list` shows a tool, and `tools/call` runs it, only for a staff member this holds for. */
export const mayUse = (actor: Actor, tool: McpTool): boolean => tool.permissions.length === 0 || tool.permissions.some((p) => actorHasPermission(actor, p));

/** The tool as `tools/list` returns it. Claude asks for a title and one of the two hints on every tool. */
export function describeTool(tool: McpTool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: z.toJSONSchema(tool.input, { io: "input" }),
    annotations: { title: tool.title, readOnlyHint: tool.access === "read", destructiveHint: tool.access === "write", openWorldHint: false },
  };
}
