/**
 * The MCP endpoint: the bearer check and its discovery header, both protocol eras, JSON-RPC
 * errors, the per-role tool list, the audit row of every call and the per-connection limit.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { auditLog, oauthTokens, roles, users } from "@beam/db/schema";
import { windowStart } from "@beam/core/platform";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));

const { and, desc, eq, setAppDb, sql } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { connect, setConnectorFlag } = await import("../oauth/test-helpers");
const { revokeGrant } = await import("../oauth/server");
const { handleMcp, LEGACY_VERSIONS, MCP_RATE_LIMIT, MODERN_VERSION } = await import("./protocol");

const ENDPOINT = "https://beam.test/api/mcp";
const META = {
  "io.modelcontextprotocol/protocolVersion": MODERN_VERSION,
  "io.modelcontextprotocol/clientInfo": { name: "test-client", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

let h: DbHandle;
let c: Awaited<ReturnType<typeof connect>>;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});
beforeEach(async () => {
  await setConnectorFlag(h.db, "on");
  await h.db.execute(sql`delete from rate_limits`);
  c = await connect(h.db, ["email.write", "persons.read", "reports.read"]);
});

type Rpc = { jsonrpc: string; id?: string | number; result?: Record<string, unknown>; error?: { code: number; message: string; data?: Record<string, unknown> } };

function send(body: unknown, opts: { token?: string | null; headers?: Record<string, string>; method?: string } = {}): Promise<Response> {
  const token = opts.token === undefined ? c.accessToken : opts.token;
  const headers = new Headers({ "content-type": "application/json", accept: "application/json, text/event-stream", ...opts.headers });
  if (token) headers.set("authorization", `Bearer ${token}`);
  const method = opts.method ?? "POST";
  return handleMcp(new Request(ENDPOINT, { method, headers, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) }));
}

/** A request of the handshake revisions (no `_meta`, no method headers). */
async function legacy(method: string, params?: Record<string, unknown>, headers: Record<string, string> = {}): Promise<{ status: number; rpc: Rpc }> {
  const res = await send({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }, { headers });
  return { status: res.status, rpc: (await res.json()) as Rpc };
}

/** A 2026-07-28 request; `headers` overrides a mirrored header, `drop` leaves one out, `meta` changes `_meta`. */
async function modern(
  method: string,
  params: Record<string, unknown> = {},
  opts: { headers?: Record<string, string>; drop?: string[]; meta?: Record<string, unknown> } = {},
): Promise<{ status: number; rpc: Rpc }> {
  const headers: Record<string, string> = { "mcp-protocol-version": MODERN_VERSION, "mcp-method": method, ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}), ...opts.headers };
  for (const name of opts.drop ?? []) delete headers[name];
  const res = await send({ jsonrpc: "2.0", id: "m-1", method, params: { ...params, _meta: opts.meta ?? META } }, { headers });
  return { status: res.status, rpc: (await res.json()) as Rpc };
}

const toolNames = (rpc: Rpc) => (rpc.result!.tools as { name: string }[]).map((t) => t.name);
const lastCall = async () => (await h.db.select().from(auditLog).where(and(eq(auditLog.action, "mcp.tool_call"), eq(auditLog.entityId, c.grantId))).orderBy(desc(auditLog.createdAt)).limit(1))[0];

describe("flag, method and origin", () => {
  it("answers 404 for every method while the flag is off, even with a valid token", async () => {
    await setConnectorFlag(h.db, "off");
    for (const method of ["POST", "GET", "DELETE"]) expect((await send({ jsonrpc: "2.0", id: 1, method: "ping" }, { method })).status).toBe(404);
  });

  it("accepts POST only", async () => {
    for (const method of ["GET", "DELETE"]) {
      const res = await send(null, { method });
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
  });

  it("refuses a browser origin it does not know with 403", async () => {
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    expect((await send(ping, { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await send(ping, { headers: { origin: "null" } })).status).toBe(403);
    expect((await send(ping, { headers: { origin: "https://claude.ai" } })).status).toBe(200);
    expect((await send(ping, { headers: { origin: "https://beam.test" } })).status).toBe(200);
  });
});

describe("the bearer token", () => {
  const CHALLENGE = 'resource_metadata="https://beam.test/.well-known/oauth-protected-resource/api/mcp", scope="prepare"';
  const ping = { jsonrpc: "2.0", id: 1, method: "ping" };

  it("401 with the discovery header when no token is sent", async () => {
    const res = await send(ping, { token: null });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe(`Bearer ${CHALLENGE}`);
  });

  it("401 with the discovery header for an unknown, expired or revoked token", async () => {
    const expectInvalid = async (token: string) => {
      const res = await send(ping, { token });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe(`Bearer error="invalid_token", ${CHALLENGE}`);
    };
    await expectInvalid("not-a-token");
    await expectInvalid(c.refreshToken);
    expect((await send(ping)).status).toBe(200);
    await h.db.update(oauthTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(and(eq(oauthTokens.grantId, c.grantId), eq(oauthTokens.kind, "access")));
    await expectInvalid(c.accessToken);
    const other = await connect(h.db, ["email.write", "persons.read", "reports.read"]);
    expect((await send(ping, { token: other.accessToken })).status).toBe(200);
    await revokeGrant(h.db, other.grantId);
    await expectInvalid(other.accessToken);
  });

  it("fails on the next request for a disabled user, and with 403 for a user who lost the connect permission", async () => {
    expect((await send(ping)).status).toBe(200);
    await h.db.update(roles).set({ permissions: ["persons.read", "reports.read"] }).where(eq(roles.key, "marketing"));
    expect((await send(ping)).status).toBe(403);
    expect((await send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "whoami" } })).status).toBe(403);
    await h.db.update(roles).set({ permissions: ["email.write"] }).where(eq(roles.key, "marketing"));
    expect((await send(ping)).status).toBe(200);
    await h.db.update(users).set({ status: "disabled" }).where(eq(users.id, c.user.id));
    expect((await send(ping)).status).toBe(401);
  });
});

describe("the handshake revisions (2025-03-26 to 2025-11-25)", () => {
  it("initialize, initialized, ping, tools/list and tools/call", async () => {
    for (const version of LEGACY_VERSIONS) {
      const init = await legacy("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "claude-ai", version: "1" } });
      expect(init.status).toBe(200);
      expect(init.rpc).toMatchObject({ jsonrpc: "2.0", id: 1, result: { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: "beam" } } });
      expect(init.rpc.result).not.toHaveProperty("resultType");
    }
    // A version this server does not speak: it answers with its newest handshake revision.
    expect((await legacy("initialize", { protocolVersion: "2024-11-05", capabilities: {} })).rpc.result).toMatchObject({ protocolVersion: "2025-11-25" });

    const notified = await send({ jsonrpc: "2.0", method: "notifications/initialized" }, { headers: { "mcp-protocol-version": "2025-06-18" } });
    expect(notified.status).toBe(202);
    expect(await notified.text()).toBe("");

    expect((await legacy("ping", undefined, { "mcp-protocol-version": "2025-11-25" })).rpc).toEqual({ jsonrpc: "2.0", id: 1, result: {} });

    const list = await legacy("tools/list", {}, { "mcp-protocol-version": "2025-06-18" });
    expect(toolNames(list.rpc)).toEqual(expect.arrayContaining(["whoami", "list_segments", "list_campaigns", "describe_email_blocks"]));
    const listed = list.rpc.result!.tools as { name: string; title: string; description: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean } }[];
    for (const tool of listed) {
      expect(tool.title.length).toBeGreaterThan(0);
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.inputSchema.type).toBe("object");
      // Every tool says whether it writes; a read is never destructive.
      expect(typeof tool.annotations.readOnlyHint).toBe("boolean");
      if (tool.annotations.readOnlyHint) expect(tool.annotations).toMatchObject({ destructiveHint: false, openWorldHint: false });
    }
    expect(listed.find((t) => t.name === "whoami")!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(listed.find((t) => t.name === "create_newsletter_draft")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: false });
    expect(listed.find((t) => t.name === "archive_segment")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(listed.find((t) => t.name === "send_test_to_me")!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: true });
    // The whole list is small enough for a client to hold.
    expect(JSON.stringify(listed).length).toBeLessThan(60_000);

    const call = await legacy("tools/call", { name: "whoami", arguments: {} });
    expect(call.status).toBe(200);
    const result = call.rpc.result as { content: { type: string; text: string }[]; structuredContent: { role: { key: string } }; isError: boolean };
    expect(result.isError).toBe(false);
    expect(result.structuredContent.role.key).toBe("marketing");
    expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent);
  });

  it("answers JSON-RPC errors for unknown methods, unknown tools and bad params", async () => {
    expect(await legacy("resources/list")).toMatchObject({ status: 200, rpc: { id: 1, error: { code: -32601 } } });
    expect(await legacy("server/discover")).toMatchObject({ status: 200, rpc: { error: { code: -32601 } } });
    expect(await legacy("tools/call", { name: "send_campaign", arguments: {} })).toMatchObject({ rpc: { error: { code: -32602, message: "Unknown tool: send_campaign" } } });
    expect(await legacy("tools/call", { arguments: {} })).toMatchObject({ rpc: { error: { code: -32602 } } });
    expect(await legacy("tools/call", { name: "whoami", arguments: "nope" })).toMatchObject({ rpc: { error: { code: -32602 } } });
  });
});

describe("the per-request revision (2026-07-28)", () => {
  it("server/discover, tools/list and tools/call without a handshake", async () => {
    const discover = await modern("server/discover");
    expect(discover.status).toBe(200);
    expect(discover.rpc).toMatchObject({
      id: "m-1",
      result: { resultType: "complete", supportedVersions: expect.arrayContaining([MODERN_VERSION, "2025-11-25"]), capabilities: { tools: {} }, cacheScope: "public", _meta: { "io.modelcontextprotocol/serverInfo": { name: "beam" } } },
    });
    expect(discover.rpc.result!.ttlMs).toBeGreaterThanOrEqual(0);

    const list = await modern("tools/list");
    expect(list.rpc.result).toMatchObject({ resultType: "complete", cacheScope: "private" });
    expect(toolNames(list.rpc)).toContain("whoami");

    const call = await modern("tools/call", { name: "whoami", arguments: {} });
    expect(call).toMatchObject({ status: 200, rpc: { result: { resultType: "complete", isError: false, structuredContent: { role: { key: "marketing" } } } } });
    // The name may travel base64-encoded.
    const encoded = `=?base64?${Buffer.from("whoami").toString("base64")}?=`;
    expect((await modern("tools/call", { name: "whoami", arguments: {} }, { headers: { "mcp-name": encoded } })).status).toBe(200);
  });

  it("rejects headers that are missing or differ from the body with HeaderMismatch", async () => {
    const mismatch = { status: 400, rpc: { id: "m-1", error: { code: -32020 } } };
    expect(await modern("tools/list", {}, { drop: ["mcp-protocol-version"] })).toMatchObject(mismatch);
    expect(await modern("tools/list", {}, { headers: { "mcp-protocol-version": "2025-11-25" } })).toMatchObject(mismatch);
    expect(await modern("tools/list", {}, { drop: ["mcp-method"] })).toMatchObject(mismatch);
    expect(await modern("tools/list", {}, { headers: { "mcp-method": "tools/call" } })).toMatchObject(mismatch);
    expect(await modern("tools/call", { name: "whoami", arguments: {} }, { drop: ["mcp-name"] })).toMatchObject(mismatch);
    expect(await modern("tools/call", { name: "whoami", arguments: {} }, { headers: { "mcp-name": "list_segments" } })).toMatchObject(mismatch);
  });

  it("names the versions it speaks when asked for another", async () => {
    const future = await modern("tools/list", {}, { headers: { "mcp-protocol-version": "2099-01-01" }, meta: { ...META, "io.modelcontextprotocol/protocolVersion": "2099-01-01" } });
    expect(future).toMatchObject({ status: 400, rpc: { error: { code: -32022, data: { requested: "2099-01-01", supported: expect.arrayContaining([MODERN_VERSION]) } } } });
    // The header alone announces an unknown version.
    const res = await send({ jsonrpc: "2.0", id: 3, method: "tools/list" }, { headers: { "mcp-protocol-version": "1900-01-01" } });
    expect(res.status).toBe(400);
    expect(((await res.json()) as Rpc).error).toMatchObject({ code: -32022, data: { requested: "1900-01-01" } });
  });

  it("requires the request metadata and knows no handshake", async () => {
    const { "io.modelcontextprotocol/clientCapabilities": _caps, ...withoutCapabilities } = META;
    expect(await modern("tools/list", {}, { meta: withoutCapabilities })).toMatchObject({ status: 400, rpc: { error: { code: -32602 } } });
    const noMeta = await send({ jsonrpc: "2.0", id: 4, method: "tools/list" }, { headers: { "mcp-protocol-version": MODERN_VERSION, "mcp-method": "tools/list" } });
    expect(noMeta.status).toBe(400);
    expect(((await noMeta.json()) as Rpc).error).toMatchObject({ code: -32602 });
    expect(await modern("resources/list")).toMatchObject({ status: 404, rpc: { error: { code: -32601 } } });
    expect(await modern("initialize")).toMatchObject({ status: 404, rpc: { error: { code: -32601 } } });
  });
});

describe("malformed JSON-RPC", () => {
  const errorOf = async (body: unknown) => {
    const res = await send(body);
    return { status: res.status, rpc: (await res.json()) as Rpc };
  };

  it("parse errors and invalid requests get the JSON-RPC code and a 400", async () => {
    expect(await errorOf("{not json")).toMatchObject({ status: 400, rpc: { jsonrpc: "2.0", error: { code: -32700 } } });
    expect(await errorOf([{ jsonrpc: "2.0", id: 1, method: "ping" }])).toMatchObject({ status: 400, rpc: { error: { code: -32600 } } });
    expect(await errorOf({ jsonrpc: "2.0", id: 5 })).toMatchObject({ status: 400, rpc: { id: 5, error: { code: -32600 } } });
    expect(await errorOf({ jsonrpc: "1.0", id: 5, method: "ping" })).toMatchObject({ status: 400, rpc: { error: { code: -32600 } } });
    expect(await errorOf({ jsonrpc: "2.0", id: null, method: "ping" })).toMatchObject({ status: 400, rpc: { error: { code: -32600 } } });
    expect(await errorOf({ jsonrpc: "2.0", id: 5, method: "ping", params: [1, 2] })).toMatchObject({ status: 400, rpc: { error: { code: -32600 } } });
    expect(await errorOf("null")).toMatchObject({ status: 400, rpc: { error: { code: -32600 } } });
  });
});

describe("tools and the role", () => {
  it("a tool the role lacks the permission for is neither listed nor callable", async () => {
    await h.db.update(roles).set({ permissions: ["email.write"] }).where(eq(roles.key, "marketing"));
    const names = toolNames((await legacy("tools/list")).rpc);
    expect(names).toEqual(expect.arrayContaining(["whoami", "list_campaigns", "list_templates", "describe_email_blocks"]));
    expect(names).not.toContain("list_segments");
    expect(names).not.toContain("get_segment");
    // The tools that write segments need `persons.read` too; drafts of newsletters and campaigns need `email.write` only.
    for (const name of ["describe_segment_rules", "estimate_audience", "create_segment", "update_segment", "archive_segment", "list_automations", "get_automation"]) expect(names, name).not.toContain(name);
    expect(names).toEqual(expect.arrayContaining(["search_content", "create_newsletter_draft", "update_newsletter_draft", "preview_newsletter", "send_test_to_me", "create_campaign_draft", "update_campaign_draft", "check_campaign"]));
    expect(await legacy("tools/call", { name: "create_segment", arguments: { name: "x", definition: { op: "and", rules: [] } } })).toMatchObject({ rpc: { error: { code: -32602, message: "Unknown tool: create_segment" } } });
    expect(await legacy("tools/call", { name: "list_segments", arguments: {} })).toMatchObject({ rpc: { error: { code: -32602, message: "Unknown tool: list_segments" } } });
    expect(await lastCall()).toMatchObject({ newValue: { tool: "list_segments", ok: false } });

    // The permission is read per request: granting it opens the tool on the next call.
    await h.db.update(roles).set({ permissions: ["email.write", "persons.read"] }).where(eq(roles.key, "marketing"));
    expect(toolNames((await legacy("tools/list")).rpc)).toContain("list_segments");
    expect((await legacy("tools/call", { name: "list_segments", arguments: {} })).rpc.result).toMatchObject({ isError: false });
  });

  it("invalid arguments and unknown ids come back as tool errors the model can act on", async () => {
    const bad = await legacy("tools/call", { name: "get_segment", arguments: { segmentId: "not-a-uuid" } });
    expect(bad.rpc.result).toMatchObject({ isError: true });
    const extra = await legacy("tools/call", { name: "whoami", arguments: { unexpected: true } });
    expect(extra.rpc.result).toMatchObject({ isError: true });
    const missing = await legacy("tools/call", { name: "get_segment", arguments: { segmentId: "00000000-0000-4000-8000-00000000abcd" } });
    expect(missing.rpc.result).toMatchObject({ isError: true });
    expect((missing.rpc.result as { content: { text: string }[] }).content[0]!.text).toMatch(/^Not found/);
    expect(await lastCall()).toMatchObject({ newValue: { tool: "get_segment", ok: false } });
  });

  it("writes one audit row per call: who, which client, which tool, the outcome, never the arguments", async () => {
    const before = await h.db.select({ n: sql<number>`count(*)::int` }).from(auditLog).where(eq(auditLog.action, "mcp.tool_call"));
    const marker = "11111111-2222-4333-8444-555555555555";
    await legacy("tools/call", { name: "whoami", arguments: {} });
    expect(await lastCall()).toMatchObject({
      action: "mcp.tool_call",
      entityType: "oauth_grants",
      entityId: c.grantId,
      actor: { kind: "staff", id: c.user.id, roleKey: "marketing" },
      newValue: { tool: "whoami", client_id: c.clientId, client_name: "Claude", ok: true },
    });
    await legacy("tools/call", { name: "get_segment", arguments: { segmentId: marker } });
    const row = await lastCall();
    expect(row).toMatchObject({ newValue: { tool: "get_segment", ok: false } });
    expect(JSON.stringify(row)).not.toContain(marker);
    const after = await h.db.select({ n: sql<number>`count(*)::int` }).from(auditLog).where(eq(auditLog.action, "mcp.tool_call"));
    expect(after[0]!.n - before[0]!.n).toBe(2);
    // Reading the list or pinging is not a call.
    await legacy("tools/list");
    await legacy("ping");
    expect((await h.db.select({ n: sql<number>`count(*)::int` }).from(auditLog).where(eq(auditLog.action, "mcp.tool_call")))[0]!.n).toBe(after[0]!.n);
  });

  it("audits a write the same way: who, which client, which tool, never what was written", async () => {
    const written = await legacy("tools/call", { name: "create_newsletter_draft", arguments: { name: "Audit probe ZX4471", purpose: "newsletter", subject: { en: "A subject line ZX4471" } } });
    expect(written.rpc.result).toMatchObject({ isError: false });
    const row = (await lastCall())!;
    expect(row).toMatchObject({
      action: "mcp.tool_call",
      entityType: "oauth_grants",
      entityId: c.grantId,
      actor: { kind: "staff", id: c.user.id, roleKey: "marketing" },
      newValue: { tool: "create_newsletter_draft", client_id: c.clientId, client_name: "Claude", ok: true },
    });
    expect(JSON.stringify(row)).not.toContain("ZX4471");
    // The module's own audit row of that request carries the same request id and the staff member, like a save in the back-office.
    const sameRequest = await h.db.select().from(auditLog).where(eq(auditLog.requestId, row.requestId!));
    expect(sameRequest.map((r) => r.action).sort()).toEqual(["email.template_create", "mcp.tool_call"]);
    for (const r of sameRequest) expect(r.actor).toMatchObject({ kind: "staff", id: c.user.id });

    // A refused write is audited as not ok and leaves nothing behind.
    const refused = await legacy("tools/call", { name: "update_newsletter_draft", arguments: { templateId: "00000000-0000-4000-8000-00000000abcd", subject: { en: "Nothing ZX4471" } } });
    expect(refused.rpc.result).toMatchObject({ isError: true });
    expect(await lastCall()).toMatchObject({ newValue: { tool: "update_newsletter_draft", ok: false } });
  });
});

describe("rate limit", () => {
  it("limits per connection and answers 429 with Retry-After", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
    try {
      const start = windowStart(new Date(), MCP_RATE_LIMIT.windowSeconds);
      const expires = new Date(start.getTime() + MCP_RATE_LIMIT.windowSeconds * 1000);
      await h.db.execute(sql`insert into rate_limits (key, window_start, count, expires_at)
        values (${`mcp:grant:${c.grantId}`}, ${start.toISOString()}::timestamptz, ${MCP_RATE_LIMIT.limit - 1}, ${expires.toISOString()}::timestamptz)`);
      const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
      expect((await send(ping)).status).toBe(200);
      const limited = await send(ping);
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      // Another connection has its own budget.
      const other = await connect(h.db, ["email.write", "persons.read", "reports.read"]);
      expect((await send(ping, { token: other.accessToken })).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});
