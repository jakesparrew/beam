/**
 * The OAuth authorization server of the Claude connector: registration and redirect URIs, the
 * authorization request, PKCE and single-use codes, token rotation with reuse detection, and the
 * fresh read of the staff member behind every access token.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, makeUser } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { oauthGrants, oauthTokens, roles, users } from "@beam/db/schema";

process.env.APP_URL = "https://beam.test";

const { eq, setAppDb, sql } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const server = await import("./server");
const { authorizeParams, connect, consent, newClient, pkce, REDIRECT, staffWith, tokenForm } = await import("./test-helpers");

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const MINUTE = 60_000;
const later = (ms: number) => new Date(Date.now() + ms);

/** A fresh client and consent, ready to redeem. */
async function pending(opts: { now?: Date } = {}) {
  const user = await staffWith(h.db, ["email.write"]);
  const clientId = await newClient(h.db);
  const { verifier, challenge } = pkce();
  const { grantId, code } = await consent(h.db, { clientId, userId: user.id, challenge, ...opts });
  const redeem = (over: Record<string, string> = {}, now?: Date) =>
    server.exchangeToken(h.db, tokenForm({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT, ...over }), now);
  return { user, clientId, grantId, code, verifier, redeem };
}

const refresh = (token: string, clientId: string, now?: Date) => server.exchangeToken(h.db, tokenForm({ grant_type: "refresh_token", refresh_token: token, client_id: clientId }), now);

describe("metadata", () => {
  it("names this server as the authorization server of the MCP endpoint, with S256 and public clients only", () => {
    expect(server.protectedResourceMetadata()).toMatchObject({ resource: "https://beam.test/api/mcp", authorization_servers: ["https://beam.test"] });
    expect(server.authorizationServerMetadata()).toMatchObject({
      issuer: "https://beam.test",
      authorization_endpoint: "https://beam.test/admin/oauth/authorize",
      token_endpoint: "https://beam.test/api/oauth/token",
      registration_endpoint: "https://beam.test/api/oauth/register",
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      response_types_supported: ["code"],
    });
  });

  it("the 401 challenge points at the resource metadata", () => {
    expect(server.bearerChallenge(false)).toBe('Bearer resource_metadata="https://beam.test/.well-known/oauth-protected-resource/api/mcp", scope="prepare"');
    expect(server.bearerChallenge(true)).toContain('error="invalid_token"');
  });
});

describe("client registration and redirect URIs", () => {
  it("registers a public client: no secret, whatever the request asks for", async () => {
    const result = await server.registerClient(h.db, { client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_post", grant_types: ["client_credentials"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.client).toMatchObject({ client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] });
    expect(result.client).not.toHaveProperty("client_secret");
  });

  it("refuses a redirect URI that is neither https nor loopback http", async () => {
    // Only Claude's own hosts may be an https callback: a look-alike host cannot register (consent phishing).
    for (const uri of ["http://example.com/callback", "myapp://callback", "javascript:alert(1)", "https://claude.ai/cb#fragment", "https://user:pw@claude.ai/cb", "not a url", "https://claude-ai.evil.example/cb", "https://evil.example/claude.ai", "https://claude.ai.evil.example/cb", "https://claude.ai:8443/cb"]) {
      expect(await server.registerClient(h.db, { redirect_uris: [uri] }), uri).toMatchObject({ ok: false, error: "invalid_redirect_uri" });
      // One bad URI refuses the whole registration.
      expect(await server.registerClient(h.db, { redirect_uris: [REDIRECT, uri] }), uri).toMatchObject({ ok: false });
    }
    expect(await server.registerClient(h.db, { client_name: "x" })).toMatchObject({ ok: false, error: "invalid_client_metadata" });
    expect(await server.registerClient(h.db, { redirect_uris: [] })).toMatchObject({ ok: false, error: "invalid_client_metadata" });
  });

  it("accepts loopback http for native clients", async () => {
    for (const uri of ["http://localhost:3118/callback", "http://127.0.0.1/callback", "http://[::1]:9000/cb"]) {
      expect((await server.registerClient(h.db, { redirect_uris: [uri] })).ok, uri).toBe(true);
    }
  });

  it("matches an https redirect URI exactly", () => {
    const match = (presented: string) => server.redirectUriMatches(REDIRECT, presented);
    expect(match(REDIRECT)).toBe(true);
    expect(match(`${REDIRECT}/`)).toBe(false);
    expect(match(`${REDIRECT}?next=1`)).toBe(false);
    expect(match("https://claude.ai.evil.example/api/mcp/auth_callback")).toBe(false);
    expect(match("https://claude.ai:8443/api/mcp/auth_callback")).toBe(false);
    expect(match("https://CLAUDE.ai/api/mcp/auth_callback")).toBe(false);
    expect(match("http://claude.ai/api/mcp/auth_callback")).toBe(false);
  });

  it("lets a loopback redirect differ in its port only", () => {
    const match = (presented: string) => server.redirectUriMatches("http://localhost/callback", presented);
    expect(match("http://localhost:3118/callback")).toBe(true);
    expect(match("http://localhost:3118/other")).toBe(false);
    expect(match("http://127.0.0.1:3118/callback")).toBe(false);
    expect(match("https://localhost:3118/callback")).toBe(false);
    expect(match("http://localhost.evil.example:3118/callback")).toBe(false);
  });
});

describe("the authorization request", () => {
  it("shows an unknown client or redirect URI to the staff member and never redirects", async () => {
    const clientId = await newClient(h.db);
    const { challenge } = pkce();
    expect(await server.checkAuthorizeRequest(h.db, authorizeParams("00000000-0000-4000-8000-000000000000", challenge))).toEqual({ kind: "invalid", reason: "unknown_client" });
    expect(await server.checkAuthorizeRequest(h.db, authorizeParams("not-a-uuid", challenge))).toEqual({ kind: "invalid", reason: "unknown_client" });
    expect(await server.checkAuthorizeRequest(h.db, authorizeParams(clientId, challenge, { redirect_uri: "https://evil.example/callback" }))).toEqual({ kind: "invalid", reason: "invalid_redirect_uri" });
    const { redirect_uri: _omitted, ...withoutRedirect } = authorizeParams(clientId, challenge);
    expect(await server.checkAuthorizeRequest(h.db, withoutRedirect)).toEqual({ kind: "invalid", reason: "invalid_redirect_uri" });
  });

  it("refuses a missing challenge, the plain method and other response types with an OAuth error to the client", async () => {
    const clientId = await newClient(h.db);
    const { challenge, verifier } = pkce();
    const errorOf = async (extra: Parameters<typeof authorizeParams>[2]) => {
      const check = await server.checkAuthorizeRequest(h.db, authorizeParams(clientId, challenge, extra));
      expect(check.kind).toBe("redirect");
      const url = new URL((check as { url: string }).url);
      expect(`${url.origin}${url.pathname}`).toBe(REDIRECT);
      expect(url.searchParams.get("state")).toBe("state-123");
      expect(url.searchParams.get("iss")).toBe("https://beam.test");
      expect(url.searchParams.has("code")).toBe(false);
      return url.searchParams.get("error");
    };
    expect(await errorOf({ code_challenge: undefined })).toBe("invalid_request");
    expect(await errorOf({ code_challenge_method: undefined })).toBe("invalid_request");
    expect(await errorOf({ code_challenge_method: "plain", code_challenge: verifier })).toBe("invalid_request");
    expect(await errorOf({ code_challenge_method: "plain" })).toBe("invalid_request");
    expect(await errorOf({ code_challenge: "too-short" })).toBe("invalid_request");
    expect(await errorOf({ response_type: "token" })).toBe("unsupported_response_type");
    expect(await errorOf({ resource: "https://other.example/mcp" })).toBe("invalid_target");
  });

  it("accepts a complete request, with or without the resource of this server", async () => {
    const clientId = await newClient(h.db, [REDIRECT], "Claude");
    const { challenge } = pkce();
    for (const resource of [undefined, "https://beam.test/api/mcp", "https://beam.test/api/mcp/"]) {
      const check = await server.checkAuthorizeRequest(h.db, authorizeParams(clientId, challenge, resource ? { resource } : {}));
      expect(check).toMatchObject({ kind: "consent", request: { clientId, clientName: "Claude", redirectHost: "claude.ai", isLoopback: false, state: "state-123" } });
    }
  });
});

describe("the authorization code and PKCE", () => {
  it("redeems a code once for an access and a refresh token, and stores only hashes", async () => {
    const p = await pending();
    const result = await p.redeem();
    expect(result).toMatchObject({ ok: true, body: { token_type: "Bearer", expires_in: 3600, scope: "prepare" } });
    if (!result.ok) return;
    const identity = await server.resolveAccessToken(h.db, result.body.access_token);
    expect(identity).toMatchObject({ grantId: p.grantId, clientId: p.clientId, clientName: "Claude", actor: { kind: "staff", userId: p.user.id } });

    const stored = JSON.stringify([await h.db.select().from(oauthGrants).where(eq(oauthGrants.id, p.grantId)), await h.db.select().from(oauthTokens).where(eq(oauthTokens.grantId, p.grantId))]);
    for (const secret of [p.code, p.verifier, result.body.access_token, result.body.refresh_token]) expect(stored).not.toContain(secret);
  });

  it("refuses a wrong verifier and a missing one, and still accepts the right one", async () => {
    const p = await pending();
    expect(await p.redeem({ code_verifier: pkce().verifier })).toMatchObject({ ok: false, status: 400, error: "invalid_grant" });
    expect(await p.redeem({ code_verifier: "" })).toMatchObject({ ok: false, error: "invalid_request" });
    expect((await p.redeem()).ok).toBe(true);
  });

  it("refuses a code a second time and ends the tokens of the first redemption", async () => {
    const p = await pending();
    const first = await p.redeem();
    expect(first.ok).toBe(true);
    expect(await p.redeem()).toMatchObject({ ok: false, error: "invalid_grant" });
    if (first.ok) {
      expect(await server.resolveAccessToken(h.db, first.body.access_token)).toBeNull();
      expect(await refresh(first.body.refresh_token, p.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });
    }
  });

  it("refuses an expired code", async () => {
    const p = await pending();
    expect(await p.redeem({}, later(server.OAUTH_TTL.codeMs + 1000))).toMatchObject({ ok: false, error: "invalid_grant" });
    // Just inside its lifetime it still works.
    expect((await p.redeem({}, later(server.OAUTH_TTL.codeMs - 1000))).ok).toBe(true);
  });

  it("refuses a code presented by another client or with another redirect URI", async () => {
    const p = await pending();
    const other = await newClient(h.db);
    expect(await p.redeem({ client_id: other })).toMatchObject({ ok: false, error: "invalid_grant" });
    expect(await p.redeem({ redirect_uri: "https://claude.ai/api/mcp/other" })).toMatchObject({ ok: false, error: "invalid_grant" });
    expect(await p.redeem({ client_id: "00000000-0000-4000-8000-000000000000" })).toMatchObject({ ok: false, status: 401, error: "invalid_client" });
    expect(await p.redeem({ resource: "https://other.example/mcp" })).toMatchObject({ ok: false, error: "invalid_target" });
    expect(await p.redeem({ grant_type: "client_credentials" })).toMatchObject({ ok: false, error: "unsupported_grant_type" });
    expect(await p.redeem({ grant_type: "password" })).toMatchObject({ ok: false, error: "unsupported_grant_type" });
    // None of the refusals used the code up.
    expect((await p.redeem()).ok).toBe(true);
  });

  it("issues nothing when the staff member was disabled between consent and redemption", async () => {
    const p = await pending();
    await h.db.update(users).set({ status: "disabled" }).where(eq(users.id, p.user.id));
    expect(await p.redeem()).toMatchObject({ ok: false, error: "invalid_grant" });
  });
});

describe("access tokens", () => {
  it("resolves nothing for an unknown, expired or revoked token", async () => {
    const c = await connect(h.db);
    expect(await server.resolveAccessToken(h.db, "")).toBeNull();
    expect(await server.resolveAccessToken(h.db, "unknown-token")).toBeNull();
    // A refresh token is not an access token.
    expect(await server.resolveAccessToken(h.db, c.refreshToken)).toBeNull();
    expect(await server.resolveAccessToken(h.db, c.accessToken, later(server.OAUTH_TTL.accessMs - MINUTE))).not.toBeNull();
    expect(await server.resolveAccessToken(h.db, c.accessToken, later(server.OAUTH_TTL.accessMs + MINUTE))).toBeNull();
    await server.revokeGrant(h.db, c.grantId);
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toBeNull();
  });

  it("fails at once for a disabled user, a user without MFA and a customer account", async () => {
    const c = await connect(h.db);
    await h.db.update(users).set({ status: "disabled" }).where(eq(users.id, c.user.id));
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toBeNull();
    await h.db.update(users).set({ status: "active", mfaEnrolledAt: null }).where(eq(users.id, c.user.id));
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toBeNull();
    await h.db.update(users).set({ mfaEnrolledAt: new Date() }).where(eq(users.id, c.user.id));
    expect(await server.resolveAccessToken(h.db, c.accessToken)).not.toBeNull();

    // A grant can never stand for a portal customer, however its row came to be.
    const customer = await makeUser(h.db, { audience: "customer" });
    await h.db.update(oauthGrants).set({ userId: customer.id }).where(eq(oauthGrants.id, c.grantId));
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toBeNull();
  });

  it("reads the role's permissions on every call", async () => {
    const c = await connect(h.db, ["email.write", "persons.read"]);
    const permissions = async () => [...((await server.resolveAccessToken(h.db, c.accessToken))?.actor.permissions ?? [])].sort();
    expect(await permissions()).toEqual(["email.write", "persons.read"]);
    await h.db.update(roles).set({ permissions: ["reports.read"] }).where(eq(roles.key, "marketing"));
    expect(await permissions()).toEqual(["reports.read"]);
    // A role change takes effect the same way.
    await makeUser(h.db, { roleKey: "reception" });
    await h.db.update(roles).set({ permissions: ["bookings.read"] }).where(eq(roles.key, "reception"));
    await h.db.update(users).set({ roleKey: "reception" }).where(eq(users.id, c.user.id));
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toMatchObject({ user: { roleKey: "reception" } });
    expect(await permissions()).toEqual(["bookings.read"]);
  });

  it("a connection made when the consent screen said less has to sign in again", async () => {
    const c = await connect(h.db);
    await h.db.update(oauthGrants).set({ scope: "newsletters" }).where(eq(oauthGrants.id, c.grantId));
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toBeNull();
    expect(await server.resolveGrant(h.db, c.grantId)).toBeNull();
    expect(await refresh(c.refreshToken, c.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });
  });

  it("resolveGrant: the same staff member without a token, while the role may connect", async () => {
    const c = await connect(h.db, ["*"]);
    expect(await server.resolveGrant(h.db, c.grantId)).toMatchObject({ grantId: c.grantId, actor: { userId: c.user.id } });
    await h.db.update(roles).set({ permissions: ["site.edit"] }).where(eq(roles.key, "marketing"));
    expect(await server.resolveGrant(h.db, c.grantId)).toBeNull();
    expect(await server.resolveGrant(h.db, "not-a-grant")).toBeNull();
  });

  it("is bound to this server's MCP endpoint", async () => {
    const c = await connect(h.db);
    await h.db.update(oauthGrants).set({ resource: "https://other.example/api/mcp" }).where(eq(oauthGrants.id, c.grantId));
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toBeNull();
  });

  it("records when the connection was last used", async () => {
    const c = await connect(h.db);
    await server.resolveAccessToken(h.db, c.accessToken);
    const [grant] = await h.db.select({ lastUsedAt: oauthGrants.lastUsedAt }).from(oauthGrants).where(eq(oauthGrants.id, c.grantId));
    expect(grant!.lastUsedAt).toBeInstanceOf(Date);
  });
});

describe("refresh tokens", () => {
  it("rotates on every use", async () => {
    const c = await connect(h.db);
    const next = await refresh(c.refreshToken, c.clientId);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.body.refresh_token).not.toBe(c.refreshToken);
    expect(next.body.access_token).not.toBe(c.accessToken);
    expect(await server.resolveAccessToken(h.db, next.body.access_token)).toMatchObject({ grantId: c.grantId });
    expect((await refresh(next.body.refresh_token, c.clientId)).ok).toBe(true);
  });

  it("revokes the whole grant when an old refresh token comes back", async () => {
    const c = await connect(h.db);
    const next = await refresh(c.refreshToken, c.clientId);
    expect(next.ok).toBe(true);
    expect(await refresh(c.refreshToken, c.clientId)).toMatchObject({ ok: false, status: 400, error: "invalid_grant" });
    const [grant] = await h.db.select({ revokedAt: oauthGrants.revokedAt }).from(oauthGrants).where(eq(oauthGrants.id, c.grantId));
    expect(grant!.revokedAt).toBeInstanceOf(Date);
    expect(await server.resolveAccessToken(h.db, c.accessToken)).toBeNull();
    if (next.ok) {
      expect(await server.resolveAccessToken(h.db, next.body.access_token)).toBeNull();
      expect(await refresh(next.body.refresh_token, c.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });
    }
  });

  it("refuses another client, an expired token, an access token and a disabled user without touching the grant", async () => {
    const c = await connect(h.db);
    const other = await newClient(h.db);
    expect(await refresh(c.refreshToken, other)).toMatchObject({ ok: false, error: "invalid_grant" });
    expect(await refresh(c.accessToken, c.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });
    expect(await refresh("", c.clientId)).toMatchObject({ ok: false, error: "invalid_request" });
    expect(await refresh(c.refreshToken, c.clientId, later(server.OAUTH_TTL.refreshMs + MINUTE))).toMatchObject({ ok: false, error: "invalid_grant" });
    await h.db.update(users).set({ status: "disabled" }).where(eq(users.id, c.user.id));
    expect(await refresh(c.refreshToken, c.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });
    await h.db.update(users).set({ status: "active" }).where(eq(users.id, c.user.id));
    expect((await refresh(c.refreshToken, c.clientId)).ok).toBe(true);
  });

  it("revokeUserGrants ends every connection of one user and no one else's", async () => {
    const a = await connect(h.db);
    const b = await connect(h.db);
    expect(await server.revokeUserGrants(h.db, a.user.id)).toBe(1);
    expect(await server.resolveAccessToken(h.db, a.accessToken)).toBeNull();
    expect(await refresh(a.refreshToken, a.clientId)).toMatchObject({ ok: false, error: "invalid_grant" });
    expect(await server.resolveAccessToken(h.db, b.accessToken)).not.toBeNull();
  });
});

describe("housekeeping", () => {
  it("platform.prune_ephemeral removes expired tokens, spent grants and clients nobody consented to", async () => {
    const { runJobTwice } = await import("@/lib/testing");
    const live = await connect(h.db);
    const lapsed = await connect(h.db);
    await h.db.update(oauthTokens).set({ expiresAt: new Date(Date.now() - MINUTE) }).where(eq(oauthTokens.grantId, lapsed.grantId));
    await h.db.update(oauthGrants).set({ codeExpiresAt: new Date(Date.now() - MINUTE) }).where(eq(oauthGrants.id, lapsed.grantId));
    const abandoned = await newClient(h.db);
    await h.db.execute(sql`update oauth_clients set created_at = now() - interval '31 days' where id = ${abandoned}`);
    const fresh = await newClient(h.db);

    await runJobTwice(h.db, "platform.prune_ephemeral", {});
    const ids = async (table: "oauth_grants" | "oauth_clients") =>
      ((await h.db.execute(sql`select id::text as id from ${sql.identifier(table)}`)) as unknown as { rows: { id: string }[] }).rows.map((r) => r.id);
    expect(await ids("oauth_grants")).toContain(live.grantId);
    expect(await ids("oauth_grants")).not.toContain(lapsed.grantId);
    expect(await ids("oauth_clients")).toEqual(expect.arrayContaining([live.clientId, fresh]));
    expect(await ids("oauth_clients")).not.toContain(abandoned);
    expect(await server.resolveAccessToken(h.db, live.accessToken)).not.toBeNull();
  });
});
