/**
 * The consent step of the Claude connector and its public routes: who may authorize (a staff
 * session that passed MFA, with the connect permission), what the client gets back on approval
 * and denial, who may disconnect, and that everything answers 404 while the flag is off.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createTestDb, makeUser } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { auditLog, oauthGrants } from "@beam/db/schema";

process.env.APP_URL = "https://beam.test";

const jar = new Map<string, string>();
const requestHeaders: Record<string, string> = {};
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
      set: (name: string, value: string) => void jar.set(name, value),
      delete: (name: string) => void jar.delete(name),
    }),
  headers: () => Promise.resolve(new Headers({ "x-forwarded-for": "192.0.2.44", ...requestHeaders })),
}));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
}));
vi.mock("@/modules/email/api", () => ({ sendTransactional: () => Promise.resolve({ emailMessageId: "m", jobId: "j" }) }));

const actions = await import("../actions");
const { createAuthSession, safeReturnTo, SESSION_COOKIE } = await import("@/lib/auth");
const { desc, eq, setAppDb, sql } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const server = await import("./server");
const { authorizeParams, connect, newClient, pkce, REDIRECT, setConnectorFlag, staffWith, tokenForm } = await import("./test-helpers");
const { default: AuthorizePage } = await import("@/app/(admin-auth)/admin/oauth/authorize/page");
const { default: ConnectPage } = await import("@/app/(admin)/admin/connect/page");
const asMetadata = await import("@/app/.well-known/oauth-authorization-server/route");
const prMetadata = await import("@/app/.well-known/oauth-protected-resource/[[...path]]/route");
const registerRoute = await import("@/app/api/oauth/register/route");
const tokenRoute = await import("@/app/api/oauth/token/route");

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});
beforeEach(async () => {
  jar.clear();
  for (const key of Object.keys(requestHeaders)) delete requestHeaders[key];
  await setConnectorFlag(h.db, "on");
  await h.db.execute(sql`delete from rate_limits`);
});

type Params = ReturnType<typeof authorizeParams>;
const pathOf = (params: Params) => `/admin/oauth/authorize?${new URLSearchParams(params).toString()}`;

/** Opens the consent page as the browser would: the proxy puts the path and query in `x-pathname`. */
async function open(params: Params): Promise<{ html: string } | { redirect: string } | { notFound: true }> {
  requestHeaders["x-pathname"] = pathOf(params);
  try {
    return { html: renderToStaticMarkup(await AuthorizePage({ searchParams: Promise.resolve(params) })) };
  } catch (error) {
    const message = (error as Error).message;
    if (message === "NOT_FOUND") return { notFound: true };
    if (message.startsWith("REDIRECT ")) return { redirect: message.slice("REDIRECT ".length) };
    throw error;
  }
}

async function signIn(user: { id: string; roleKey: string | null }, opts: { mfa?: boolean } = {}) {
  const { token } = await createAuthSession(h.db, {
    userId: user.id,
    audience: user.roleKey ? "staff" : "customer",
    roleKey: user.roleKey,
    now: new Date(),
    mfaAt: opts.mfa === false ? null : new Date(),
  });
  jar.set(SESSION_COOKIE, token);
}

async function request() {
  const clientId = await newClient(h.db, [REDIRECT], "Claude");
  const { verifier, challenge } = pkce();
  return { clientId, verifier, params: authorizeParams(clientId, challenge) };
}

const grantsOf = (clientId: string) => h.db.select().from(oauthGrants).where(eq(oauthGrants.clientId, clientId));
const lastAudit = async (action: string) => (await h.db.select().from(auditLog).where(eq(auditLog.action, action)).orderBy(desc(auditLog.createdAt)).limit(1))[0];

describe("the flag", () => {
  it("off or 'testers': the metadata, registration, token and consent routes answer as if they did not exist", async () => {
    const r = await request();
    const user = await staffWith(h.db, ["email.write"]);
    await signIn(user);
    for (const state of ["off", "testers"] as const) {
      await setConnectorFlag(h.db, state);
      expect((await asMetadata.GET()).status).toBe(404);
      expect((await prMetadata.GET(new Request("https://beam.test/x"), { params: Promise.resolve({}) })).status).toBe(404);
      expect((await prMetadata.GET(new Request("https://beam.test/x"), { params: Promise.resolve({ path: ["api", "mcp"] }) })).status).toBe(404);
      const register = await registerRoute.POST(new Request("https://beam.test/api/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: [REDIRECT] }) }));
      expect(register.status).toBe(404);
      const token = await tokenRoute.POST(new Request("https://beam.test/api/oauth/token", { method: "POST", body: "grant_type=refresh_token" }));
      expect(token.status).toBe(404);
      expect(await open(r.params)).toEqual({ notFound: true });
      expect(await actions.approveConnection(r.params)).toMatchObject({ ok: false, error: { code: "not_found" } });
      expect(await actions.denyConnection(r.params)).toMatchObject({ ok: false, error: { code: "not_found" } });
    }
    expect(await grantsOf(r.clientId)).toHaveLength(0);
  });

  it("on: the metadata is served at the well-known paths", async () => {
    const as = await asMetadata.GET();
    expect(as.status).toBe(200);
    expect(await as.json()).toMatchObject({ issuer: "https://beam.test", code_challenge_methods_supported: ["S256"] });
    for (const path of [undefined, ["api", "mcp"]]) {
      const pr = await prMetadata.GET(new Request("https://beam.test/x"), { params: Promise.resolve(path ? { path } : {}) });
      expect(pr.status).toBe(200);
      expect(await pr.json()).toMatchObject({ resource: "https://beam.test/api/mcp", authorization_servers: ["https://beam.test"] });
    }
    expect((await prMetadata.GET(new Request("https://beam.test/x"), { params: Promise.resolve({ path: ["api", "other"] }) })).status).toBe(404);
  });
});

describe("registration and token routes", () => {
  const register = (body: unknown, ip = "198.51.100.7") =>
    registerRoute.POST(new Request("https://beam.test/api/oauth/register", { method: "POST", headers: { "x-forwarded-for": ip }, body: typeof body === "string" ? body : JSON.stringify(body) }));

  it("registers a client over HTTP and refuses bad metadata", async () => {
    const ok = await register({ client_name: "Claude", redirect_uris: [REDIRECT] });
    expect(ok.status).toBe(201);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const client = (await ok.json()) as Record<string, unknown>;
    expect(client).toMatchObject({ token_endpoint_auth_method: "none", redirect_uris: [REDIRECT] });
    expect(client).not.toHaveProperty("client_secret");
    expect(await (await register({ redirect_uris: ["http://example.com/cb"] })).json()).toMatchObject({ error: "invalid_redirect_uri" });
    expect((await register("{not json")).status).toBe(400);
  });

  it("limits registration per IP", async () => {
    let last = 201;
    for (let i = 0; i < 31; i++) last = (await register({ redirect_uris: [REDIRECT] }, "198.51.100.99")).status;
    expect(last).toBe(429);
    // Another address is not affected.
    expect((await register({ redirect_uris: [REDIRECT] }, "198.51.100.100")).status).toBe(201);
  });

  it("exchanges a code over HTTP (form-encoded) and answers OAuth errors as JSON", async () => {
    const r = await request();
    const user = await staffWith(h.db, ["email.write"]);
    await signIn(user);
    const approved = await actions.approveConnection(r.params);
    if (!approved.ok) throw new Error("approval failed");
    const code = new URL(approved.data.redirectTo).searchParams.get("code")!;
    const post = (fields: Record<string, string>) =>
      tokenRoute.POST(new Request("https://beam.test/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: tokenForm(fields).toString() }));
    const bad = await post({ grant_type: "authorization_code", code, code_verifier: pkce().verifier, client_id: r.clientId, redirect_uri: REDIRECT });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: "invalid_grant" });
    const good = await post({ grant_type: "authorization_code", code, code_verifier: r.verifier, client_id: r.clientId, redirect_uri: REDIRECT, resource: "https://beam.test/api/mcp" });
    expect(good.status).toBe(200);
    expect(good.headers.get("cache-control")).toBe("no-store");
    const body = (await good.json()) as { access_token: string; refresh_token: string };
    expect(await server.resolveAccessToken(h.db, body.access_token)).toMatchObject({ actor: { userId: user.id } });
  });
});

describe("who may authorize", () => {
  it("without a session the browser goes to the staff login and comes back to the same request", async () => {
    const r = await request();
    const result = await open(r.params);
    expect(result).toHaveProperty("redirect");
    const url = new URL((result as { redirect: string }).redirect, "https://beam.test");
    expect(url.pathname).toBe("/admin/login");
    const returnTo = url.searchParams.get("returnTo")!;
    expect(returnTo).toBe(pathOf(r.params));
    // What the sign-in and MFA actions send the browser to afterwards.
    expect(safeReturnTo(returnTo, "/admin")).toBe(pathOf(r.params));
    expect(await actions.approveConnection(r.params)).toMatchObject({ ok: false, error: { code: "unauthorized" } });
  });

  it("a staff session that has not passed MFA goes to the MFA step first", async () => {
    const r = await request();
    await signIn(await staffWith(h.db, ["email.write"]), { mfa: false });
    const result = (await open(r.params)) as { redirect: string };
    expect(new URL(result.redirect, "https://beam.test").pathname).toBe("/admin/mfa/verify");
    expect(new URL(result.redirect, "https://beam.test").searchParams.get("returnTo")).toBe(pathOf(r.params));
    expect(await actions.approveConnection(r.params)).toMatchObject({ ok: false, error: { code: "unauthorized" } });
    expect(await grantsOf(r.clientId)).toHaveLength(0);
  });

  it("a customer (portal) session cannot authorize", async () => {
    const r = await request();
    await signIn(await makeUser(h.db, { audience: "customer" }));
    const result = (await open(r.params)) as { redirect: string };
    expect(new URL(result.redirect, "https://beam.test").pathname).toBe("/admin/login");
    expect(await actions.approveConnection(r.params)).toMatchObject({ ok: false, error: { code: "unauthorized" } });
    expect(await actions.denyConnection(r.params)).toMatchObject({ ok: false, error: { code: "unauthorized" } });
    expect(await grantsOf(r.clientId)).toHaveLength(0);
  });

  it("a staff member without the connect permission sees why, and cannot approve", async () => {
    const r = await request();
    await signIn(await staffWith(h.db, ["persons.read", "reports.read"], "sales"));
    const result = (await open(r.params)) as { html: string };
    expect(result.html).toContain('data-testid="connector-error"');
    expect(result.html).not.toContain("<button");
    expect(await actions.approveConnection(r.params)).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(await grantsOf(r.clientId)).toHaveLength(0);
  });
});

describe("the consent screen", () => {
  it("names the client, the host it returns to and what it may do", async () => {
    const r = await request();
    await signIn(await staffWith(h.db, ["email.write"]));
    const { html } = (await open(r.params)) as { html: string };
    expect(html).toContain("Claude");
    expect(html).toContain("claude.ai");
    expect(html).toContain('data-testid="connector-redirect"');
    expect(html.match(/<button/g)).toHaveLength(2);
  });

  it("shows an unknown client or redirect URI instead of redirecting", async () => {
    const r = await request();
    await signIn(await staffWith(h.db, ["email.write"]));
    for (const params of [{ ...r.params, client_id: "00000000-0000-4000-8000-000000000000" }, { ...r.params, redirect_uri: "https://evil.example/callback" }]) {
      const result = await open(params);
      expect(result).toHaveProperty("html");
      expect((result as { html: string }).html).toContain('data-testid="connector-error"');
      expect(await actions.approveConnection(params)).toMatchObject({ ok: false, error: { code: "validation" } });
    }
    expect(await grantsOf(r.clientId)).toHaveLength(0);
  });

  it("sends a request without S256 back to the client as an OAuth error", async () => {
    const r = await request();
    await signIn(await staffWith(h.db, ["email.write"]));
    const { code_challenge_method: _dropped, ...noMethod } = r.params;
    for (const params of [noMethod, { ...r.params, code_challenge_method: "plain" }]) {
      const result = (await open(params)) as { redirect: string };
      const url = new URL(result.redirect);
      expect(`${url.origin}${url.pathname}`).toBe(REDIRECT);
      expect(url.searchParams.get("error")).toBe("invalid_request");
      expect(url.searchParams.get("state")).toBe("state-123");
      const approved = await actions.approveConnection(params);
      expect(approved.ok && new URL(approved.data.redirectTo).searchParams.get("error")).toBe("invalid_request");
    }
    expect(await grantsOf(r.clientId)).toHaveLength(0);
  });
});

describe("approve and deny", () => {
  it("approval returns the code with the state and the issuer; the code is redeemable once and the consent is audited", async () => {
    const r = await request();
    const user = await staffWith(h.db, ["email.write"]);
    await signIn(user);
    const approved = await actions.approveConnection(r.params);
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;
    const url = new URL(approved.data.redirectTo);
    expect(`${url.origin}${url.pathname}`).toBe(REDIRECT);
    expect(url.searchParams.get("state")).toBe("state-123");
    expect(url.searchParams.get("iss")).toBe("https://beam.test");
    const code = url.searchParams.get("code")!;
    expect(code.length).toBeGreaterThanOrEqual(43);

    const [grant] = await grantsOf(r.clientId);
    expect(grant).toMatchObject({ userId: user.id, resource: "https://beam.test/api/mcp", scope: "prepare", redirectUri: REDIRECT });
    expect(grant!.codeHash).not.toBe(code);
    const audit = await lastAudit("oauth.approve");
    expect(audit).toMatchObject({ entityType: "oauth_grants", entityId: grant!.id, actor: { kind: "staff", id: user.id }, newValue: { client_name: "Claude", redirect_host: "claude.ai" } });
    expect(JSON.stringify(audit)).not.toContain(code);

    const form = tokenForm({ grant_type: "authorization_code", code, code_verifier: r.verifier, client_id: r.clientId, redirect_uri: REDIRECT });
    expect((await server.exchangeToken(h.db, form)).ok).toBe(true);
    expect((await server.exchangeToken(h.db, form)).ok).toBe(false);
  });

  it("denial gives the client access_denied with its state and stores nothing", async () => {
    const r = await request();
    await signIn(await staffWith(h.db, ["email.write"]));
    const denied = await actions.denyConnection(r.params);
    expect(denied.ok).toBe(true);
    if (!denied.ok) return;
    const url = new URL(denied.data.redirectTo);
    expect(`${url.origin}${url.pathname}`).toBe(REDIRECT);
    expect(url.searchParams.get("error")).toBe("access_denied");
    expect(url.searchParams.get("state")).toBe("state-123");
    expect(url.searchParams.get("iss")).toBe("https://beam.test");
    expect(url.searchParams.has("code")).toBe(false);
    expect(await grantsOf(r.clientId)).toHaveLength(0);
  });
});

describe("disconnecting", () => {
  it("a staff member ends their own connection; another's needs users.manage", async () => {
    const mine = await connect(h.db, ["email.write"], "marketing");
    const theirs = await connect(h.db, ["email.write"], "sales");
    await signIn(mine.user);
    expect(await actions.revokeConnection({ grantId: theirs.grantId })).toMatchObject({ ok: false, error: { code: "forbidden" } });
    expect(await server.resolveAccessToken(h.db, theirs.accessToken)).not.toBeNull();
    expect((await actions.revokeConnection({ grantId: mine.grantId })).ok).toBe(true);
    expect(await server.resolveAccessToken(h.db, mine.accessToken)).toBeNull();
    expect(await lastAudit("oauth.revoke")).toMatchObject({ entityId: mine.grantId, actor: { id: mine.user.id } });

    await signIn(await staffWith(h.db, ["users.manage"], "technical_admin"));
    expect((await actions.revokeConnection({ grantId: theirs.grantId })).ok).toBe(true);
    expect(await server.resolveAccessToken(h.db, theirs.accessToken)).toBeNull();
    expect(await server.exchangeToken(h.db, tokenForm({ grant_type: "refresh_token", refresh_token: theirs.refreshToken, client_id: theirs.clientId }))).toMatchObject({ ok: false, error: "invalid_grant" });
  });

  it("revoking all sessions of a user ends their connections too", async () => {
    const target = await connect(h.db, ["email.write"], "marketing");
    await signIn(await staffWith(h.db, ["users.manage"], "technical_admin"));
    expect((await actions.revokeAllSessions({ userId: target.user.id })).ok).toBe(true);
    expect(await server.resolveAccessToken(h.db, target.accessToken)).toBeNull();
  });

  it("the connection lists show live connections only, one's own or everyone's", async () => {
    const { listConnections } = await import("../queries");
    const a = await connect(h.db, ["email.write"], "marketing");
    const b = await connect(h.db, ["email.write"], "sales");
    const own = await listConnections(h.db, { userId: a.user.id });
    expect(own.map((c) => c.grantId)).toEqual([a.grantId]);
    expect(own[0]).toMatchObject({ clientName: "Claude", redirectHost: "claude.ai", userId: a.user.id });
    const all = (await listConnections(h.db)).map((c) => c.grantId);
    expect(all).toEqual(expect.arrayContaining([a.grantId, b.grantId]));
    await server.revokeGrant(h.db, b.grantId);
    expect((await listConnections(h.db)).map((c) => c.grantId)).not.toContain(b.grantId);
    // Made when the consent screen said less: it no longer works, so it is not shown as connected.
    await h.db.update(oauthGrants).set({ scope: "newsletters" }).where(eq(oauthGrants.id, a.grantId));
    expect(await listConnections(h.db, { userId: a.user.id })).toEqual([]);
  });
});

describe("/admin/connect", () => {
  const page = async () => renderToStaticMarkup(await ConnectPage());

  it("gives the address, the steps and the start prompt, and says when one is connected", async () => {
    const user = await staffWith(h.db, ["email.write"], "reception");
    await signIn(user);
    const before = await page();
    expect(before).toContain("https://beam.test/api/mcp");
    expect(before).toMatch(/data-testid="connector-prompt"[\s\S]*whoami/);
    expect(before).not.toContain("connector-connected");
    expect(before).not.toContain('data-testid="connections"');

    const mine = await connect(h.db, ["email.write"], "marketing");
    const theirs = await connect(h.db, ["email.write"], "sales");
    await signIn(mine.user);
    const after = await page();
    expect(after).toContain("connector-connected");
    // One's own only; the list of everyone needs users.manage.
    expect(after.match(/<tr/g)).toHaveLength(2);
    await signIn(await staffWith(h.db, ["users.manage"], "technical_admin"));
    const admin = await page();
    expect(admin).toContain('data-testid="connections"');
    expect(admin).not.toContain("connector-connected");
    expect(admin).not.toContain("connector-prompt");
    await server.revokeGrant(h.db, theirs.grantId);
  });

  it("off: explains it and who switches it on, with a link for those who may; without a permission it does not exist", async () => {
    await setConnectorFlag(h.db, "off");
    await signIn(await staffWith(h.db, ["email.write"]));
    const html = await page();
    expect(html).toContain("connector-off");
    expect(html).not.toContain("/admin/settings/flags");
    expect(html).not.toContain("connector-prompt");
    await signIn(await staffWith(h.db, ["email.write", "flags.manage"]));
    expect(await page()).toContain("/admin/settings/flags");
    await signIn(await staffWith(h.db, ["bookings.read"]));
    await expect(page()).rejects.toThrow("NOT_FOUND");
  });
});
