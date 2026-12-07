/**
 * The OAuth 2.1 authorization server of the Claude connector (MCP specification 2026-07-28,
 * "Authorization"). A staff member connects an MCP client to BEAM; the client then acts as that
 * staff member, with the permissions the role holds at the moment of each request.
 *
 * - Clients are public and register themselves (RFC 7591); no secret is issued. Redirect URIs
 *   are `https` and matched exactly, or loopback `http` where the port is free (RFC 8252 7.3).
 * - Authorization code with PKCE `S256` only. A grant row is one consent: it carries the hash of
 *   its single-use code and anchors the tokens, which are bound to the MCP endpoint (RFC 8707).
 * - Access tokens (one hour) and refresh tokens (30 days, rotated on every use) are opaque
 *   random strings stored only as sha256 hashes. A refresh token or code presented a second
 *   time revokes the grant.
 * - `resolveAccessToken()` reads the user, the role and its permissions on every call: a
 *   disabled user, a changed role or a revoked grant fails on the next request.
 *
 * Client ID metadata documents are not supported: reading one means an outbound fetch from a
 * request to a URL the caller chose. Claude registers dynamically when the metadata does not
 * advertise them.
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db, DbOrTx } from "@beam/db";
import { featureFlags, oauthClients, oauthGrants, oauthTokens, type RoleKey } from "@beam/db/schema";
import type { Locale } from "@beam/core/i18n";
import { appUrl } from "@/lib/auth";
import { actorHasPermission, and, eq, isNull, sql, type Actor, type SQL } from "@/lib/ctx";
import { flag } from "@/lib/flags";
import { rowsOf } from "@/lib/sensitive";
import type { Permission } from "@/registry/types.generated";

export const MCP_FLAG = "ff_platform_mcp_connector";
/**
 * The one scope: read and prepare. What a call may do is the role's permissions, read per request.
 * A connection works only for the scope its staff member agreed to: when the tools come to do more
 * than the consent screen said (the first scope was `newsletters`), a new name makes every older
 * connection sign in and agree again.
 */
export const MCP_SCOPE = "prepare";
/** Connecting and every MCP request need this permission (no new permission string: conventions section 5). */
export const CONNECT_PERMISSION = "email.write" satisfies Permission;
/** Lifetimes in one place: the code is redeemed by the client's server at once, the refresh token slides with use. */
/** `grantMs`: a connection is renewed by signing in again after 90 days, however often it was used (security review). */
export const OAUTH_TTL = { codeMs: 5 * 60_000, accessMs: 60 * 60_000, refreshMs: 30 * 86_400_000, grantMs: 90 * 86_400_000 } as const;
/** `last_used_at` moves at most once per 5 minutes, like a session's `last_seen_at`. */
const TOUCH_MS = 5 * 60_000;

/**
 * On only in state `on`: the public discovery, registration and token calls have no user to be a
 * tester. Inside a transaction pass `tx`: the row is then read on that connection, because the
 * cached `flag()` reads on the shared handle, which a single-connection database (PGlite in
 * tests) cannot serve while a transaction is open.
 */
export async function mcpEnabled(tx?: DbOrTx): Promise<boolean> {
  if (!tx) return flag(MCP_FLAG, { kind: "public" });
  const [row] = await tx.select({ state: featureFlags.state }).from(featureFlags).where(eq(featureFlags.key, MCP_FLAG));
  return row?.state === "on";
}
export const issuer = (): string => appUrl("");
export const mcpResource = (): string => appUrl("/api/mcp");
export const resourceMetadataUrl = (): string => appUrl("/.well-known/oauth-protected-resource/api/mcp");

const sha256 = (value: string, encoding: "hex" | "base64url" = "hex"): string => createHash("sha256").update(value).digest(encoding);
const newToken = (): string => randomBytes(32).toString("base64url");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An S256 challenge is the base64url of 32 bytes; a verifier is 43 to 128 unreserved characters (RFC 7636). */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// ---------------------------------------------------------------------------
// Metadata (RFC 9728, RFC 8414)
// ---------------------------------------------------------------------------

export function protectedResourceMetadata() {
  return {
    resource: mcpResource(),
    authorization_servers: [issuer()],
    scopes_supported: [MCP_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "BEAM",
  };
}

export function authorizationServerMetadata() {
  return {
    issuer: issuer(),
    authorization_endpoint: appUrl("/admin/oauth/authorize"),
    token_endpoint: appUrl("/api/oauth/token"),
    registration_endpoint: appUrl("/api/oauth/register"),
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: [MCP_SCOPE],
    authorization_response_iss_parameter_supported: true,
  };
}

/** The `WWW-Authenticate` challenge of a 401 from the MCP endpoint (RFC 9728 5.1, RFC 6750 3). */
export function bearerChallenge(invalidToken: boolean): string {
  return `Bearer ${invalidToken ? 'error="invalid_token", ' : ""}resource_metadata="${resourceMetadataUrl()}", scope="${MCP_SCOPE}"`;
}

// ---------------------------------------------------------------------------
// Redirect URIs and the resource
// ---------------------------------------------------------------------------

/**
 * The hosts a client may send the staff member back to: Claude's own callback hosts. Any other
 * `https` host let an outsider register a look-alike "Claude" and collect a consent on the real
 * BEAM domain, and made the authorization endpoint an open redirector (security review).
 */
export const REDIRECT_HOSTS: ReadonlySet<string> = new Set(["claude.ai", "claude.com"]);

/** A redirect URI a client may register: `https` on one of `REDIRECT_HOSTS`, or `http` on a loopback host (Claude Code, the desktop app); no fragment, no credentials. */
export function parseRedirectUri(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.hash || url.username || url.password) return null;
  if (url.protocol === "https:") return REDIRECT_HOSTS.has(url.hostname) && !url.port ? url : null;
  return url.protocol === "http:" && LOOPBACK.has(url.hostname) ? url : null;
}

/** Exact string match; a loopback `http` URI may differ in its port only (RFC 8252 7.3). */
export function redirectUriMatches(registered: string, presented: string): boolean {
  const b = parseRedirectUri(presented);
  if (!b) return false;
  if (registered === presented) return true;
  const a = parseRedirectUri(registered);
  if (!a || a.protocol !== "http:" || b.protocol !== "http:") return false;
  return a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
}

/** True when `value` names this server's MCP endpoint (a trailing slash and the case of the host do not matter). */
function isMcpResource(value: string): boolean {
  const canonical = (v: string) => new URL(v).href.replace(/\/$/, "");
  try {
    return canonical(value) === canonical(mcpResource());
  } catch {
    return false;
  }
}

/** The client's redirect URI with the response parameters and `iss` (RFC 9207). */
export function clientRedirect(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  url.searchParams.set("iss", issuer());
  return url.toString();
}

// ---------------------------------------------------------------------------
// Dynamic client registration (RFC 7591)
// ---------------------------------------------------------------------------

/** Other RFC 7591 fields are accepted and ignored: every client is public, code plus refresh. */
const Registration = z.looseObject({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  client_name: z.string().max(200).optional(),
});

export type RegistrationResult =
  | { ok: true; client: Record<string, unknown> }
  | { ok: false; error: "invalid_redirect_uri" | "invalid_client_metadata"; description: string };

export async function registerClient(db: DbOrTx, raw: unknown, now: Date = new Date()): Promise<RegistrationResult> {
  const parsed = Registration.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid_client_metadata", description: "redirect_uris (1 to 10 strings) is required" };
  const uris = [...new Set(parsed.data.redirect_uris)];
  if (!uris.every((u) => parseRedirectUri(u))) {
    return { ok: false, error: "invalid_redirect_uri", description: "a redirect URI must be https on claude.ai or claude.com, or http on localhost or 127.0.0.1, without a fragment" };
  }
  // eslint-disable-next-line no-control-regex
  const name = (parsed.data.client_name ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim() || "MCP client";
  const [row] = await db.insert(oauthClients).values({ name, redirectUris: uris, createdAt: now }).returning({ id: oauthClients.id });
  return {
    ok: true,
    client: {
      client_id: row!.id,
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: MCP_SCOPE,
    },
  };
}

// ---------------------------------------------------------------------------
// The authorization request
// ---------------------------------------------------------------------------

export const AUTHORIZE_PARAMS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "scope", "resource"] as const;
export type AuthorizeParams = Partial<Record<(typeof AUTHORIZE_PARAMS)[number], string>>;

export type AuthorizeRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  /** Host (and port) the browser is sent back to; the consent screen shows it. */
  redirectHost: string;
  isLoopback: boolean;
  codeChallenge: string;
  state: string | null;
};

export type AuthorizeCheck =
  /** Unknown client or redirect URI: shown to the staff member, never redirected. */
  | { kind: "invalid"; reason: "unknown_client" | "invalid_redirect_uri" }
  /** An OAuth error the client receives on its redirect URI. */
  | { kind: "redirect"; url: string }
  | { kind: "consent"; request: AuthorizeRequest };

export async function checkAuthorizeRequest(db: DbOrTx, p: AuthorizeParams): Promise<AuthorizeCheck> {
  const [client] = UUID.test(p.client_id ?? "") ? await db.select().from(oauthClients).where(eq(oauthClients.id, p.client_id!)) : [];
  if (!client) return { kind: "invalid", reason: "unknown_client" };
  const redirectUri = p.redirect_uri ?? "";
  const url = parseRedirectUri(redirectUri);
  if (!url || !client.redirectUris.some((r) => redirectUriMatches(r, redirectUri))) return { kind: "invalid", reason: "invalid_redirect_uri" };
  // The whole request must survive a trip through the login's `returnTo` (4000 characters).
  const state = p.state && p.state.length <= 1000 ? p.state : null;
  const refuse = (error: string, description: string): AuthorizeCheck => ({
    kind: "redirect",
    url: clientRedirect(redirectUri, { error, error_description: description, state }),
  });
  if (p.state && !state) return refuse("invalid_request", "state is too long");
  if (p.response_type !== "code") return refuse("unsupported_response_type", "only response_type=code is supported");
  if (p.code_challenge_method !== "S256" || !CHALLENGE.test(p.code_challenge ?? "")) {
    return refuse("invalid_request", "PKCE is required: code_challenge with code_challenge_method=S256");
  }
  if (p.resource !== undefined && !isMcpResource(p.resource)) return refuse("invalid_target", "resource must be this server's MCP endpoint");
  return {
    kind: "consent",
    request: {
      clientId: client.id,
      clientName: client.name,
      redirectUri,
      redirectHost: url.host,
      isLoopback: url.protocol === "http:",
      codeChallenge: p.code_challenge!,
      state,
    },
  };
}

/** The staff member's denial, as the client receives it. */
export function denialRedirect(request: AuthorizeRequest): string {
  return clientRedirect(request.redirectUri, { error: "access_denied", error_description: "The staff member denied the request", state: request.state });
}

/** Records the consent with a fresh single-use code; returns the redirect that carries the code. */
export async function createGrant(tx: DbOrTx, input: { request: AuthorizeRequest; userId: string }, now: Date = new Date()): Promise<{ grantId: string; redirectTo: string }> {
  const code = newToken();
  const [row] = await tx
    .insert(oauthGrants)
    .values({
      clientId: input.request.clientId,
      userId: input.userId,
      scope: MCP_SCOPE,
      resource: mcpResource(),
      redirectUri: input.request.redirectUri,
      codeHash: sha256(code),
      codeChallenge: input.request.codeChallenge,
      codeExpiresAt: new Date(now.getTime() + OAUTH_TTL.codeMs),
      createdAt: now,
    })
    .returning({ id: oauthGrants.id });
  return { grantId: row!.id, redirectTo: clientRedirect(input.request.redirectUri, { code, state: input.request.state }) };
}

// ---------------------------------------------------------------------------
// The token endpoint
// ---------------------------------------------------------------------------

export type TokenError = "invalid_request" | "invalid_client" | "invalid_grant" | "unsupported_grant_type" | "invalid_target";
export type TokenResponse =
  | { ok: true; body: { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string } }
  | { ok: false; status: 400 | 401; error: TokenError; description: string };

const refuse = (error: TokenError, description: string, status: 400 | 401 = 400): TokenResponse => ({ ok: false, status, error, description });

/** Ends a grant: no token of it resolves or refreshes again. */
export async function revokeGrant(tx: DbOrTx, grantId: string, now: Date = new Date()): Promise<void> {
  await tx.update(oauthGrants).set({ revokedAt: now }).where(and(eq(oauthGrants.id, grantId), isNull(oauthGrants.revokedAt)));
  await tx.delete(oauthTokens).where(eq(oauthTokens.grantId, grantId));
}

/**
 * Ends every connection of a user. Called where PL-9 ends the user's sessions for a security
 * reason (password reset or change, MFA reset, disabling, "revoke all sessions"); a role change
 * needs none, because permissions are read per request.
 */
export async function revokeUserGrants(tx: DbOrTx, userId: string, now: Date = new Date()): Promise<number> {
  const grants = await tx
    .update(oauthGrants)
    .set({ revokedAt: now })
    .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
    .returning({ id: oauthGrants.id });
  for (const g of grants) await tx.delete(oauthTokens).where(eq(oauthTokens.grantId, g.id));
  return grants.length;
}

/** The staff conditions of the back-office: an active staff account that has enrolled MFA. */
async function isActiveStaff(tx: DbOrTx, userId: string): Promise<boolean> {
  const rows = rowsOf(
    await tx.execute(sql`select 1 from users where id = ${userId} and status = 'active' and audience = 'staff' and role_key is not null and mfa_enrolled_at is not null`),
  );
  return rows.length > 0;
}

async function issueTokens(tx: DbOrTx, grant: { id: string; scope: string }, now: Date): Promise<TokenResponse> {
  const access = newToken();
  const refresh = newToken();
  await tx.insert(oauthTokens).values([
    { grantId: grant.id, kind: "access", tokenHash: sha256(access), expiresAt: new Date(now.getTime() + OAUTH_TTL.accessMs), createdAt: now },
    { grantId: grant.id, kind: "refresh", tokenHash: sha256(refresh), expiresAt: new Date(now.getTime() + OAUTH_TTL.refreshMs), createdAt: now },
  ]);
  return { ok: true, body: { access_token: access, token_type: "Bearer", expires_in: OAUTH_TTL.accessMs / 1000, refresh_token: refresh, scope: grant.scope } };
}

async function redeemCode(tx: DbOrTx, input: { code: string; verifier: string; clientId: string; redirectUri: string | null }, now: Date): Promise<TokenResponse> {
  if (!input.code || !VERIFIER.test(input.verifier)) return refuse("invalid_request", "code and code_verifier are required");
  const [grant] = await tx.select().from(oauthGrants).where(eq(oauthGrants.codeHash, sha256(input.code))).for("update");
  if (!grant) return refuse("invalid_grant", "unknown authorization code");
  if (grant.codeUsedAt) {
    // A code presented twice was intercepted or replayed: the tokens it produced end too.
    await revokeGrant(tx, grant.id, now);
    return refuse("invalid_grant", "authorization code already used");
  }
  if (grant.revokedAt || grant.codeExpiresAt <= now) return refuse("invalid_grant", "authorization code expired");
  if (grant.clientId !== input.clientId || (input.redirectUri !== null && input.redirectUri !== grant.redirectUri)) {
    return refuse("invalid_grant", "client_id or redirect_uri does not match the authorization request");
  }
  if (sha256(input.verifier, "base64url") !== grant.codeChallenge) return refuse("invalid_grant", "code_verifier does not match the code_challenge");
  if (!(await isActiveStaff(tx, grant.userId))) return refuse("invalid_grant", "the account is not active");
  await tx.update(oauthGrants).set({ codeUsedAt: now }).where(eq(oauthGrants.id, grant.id));
  return issueTokens(tx, grant, now);
}

async function rotateRefreshToken(tx: DbOrTx, input: { token: string; clientId: string }, now: Date): Promise<TokenResponse> {
  if (!input.token) return refuse("invalid_request", "refresh_token is required");
  const [row] = await tx
    .select({ token: oauthTokens, grant: oauthGrants })
    .from(oauthTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
    .where(and(eq(oauthTokens.tokenHash, sha256(input.token)), eq(oauthTokens.kind, "refresh")))
    .for("update");
  if (!row || row.grant.clientId !== input.clientId) return refuse("invalid_grant", "unknown refresh token");
  if (row.token.usedAt) {
    // Rotation: an old refresh token coming back means it leaked or the client lost track.
    await revokeGrant(tx, row.grant.id, now);
    return refuse("invalid_grant", "refresh token already used; the connection is revoked");
  }
  const tooOld = now.getTime() - row.grant.createdAt.getTime() > OAUTH_TTL.grantMs;
  if (row.grant.revokedAt || row.grant.scope !== MCP_SCOPE || tooOld || row.token.expiresAt <= now || !(await isActiveStaff(tx, row.grant.userId))) {
    return refuse("invalid_grant", "refresh token expired or revoked");
  }
  await tx.update(oauthTokens).set({ usedAt: now }).where(eq(oauthTokens.id, row.token.id));
  return issueTokens(tx, row.grant, now);
}

/**
 * `POST /api/oauth/token` (form-encoded): `authorization_code` with `code_verifier`, or
 * `refresh_token`. Refusals are returned, not thrown, so a revocation on reuse commits.
 */
export async function exchangeToken(db: Db, form: URLSearchParams, now: Date = new Date()): Promise<TokenResponse> {
  const grantType = form.get("grant_type");
  if (grantType !== "authorization_code" && grantType !== "refresh_token") return refuse("unsupported_grant_type", "authorization_code or refresh_token");
  const clientId = form.get("client_id") ?? "";
  const [client] = UUID.test(clientId) ? await db.select({ id: oauthClients.id }).from(oauthClients).where(eq(oauthClients.id, clientId)) : [];
  if (!client) return refuse("invalid_client", "unknown client_id", 401);
  const resource = form.get("resource");
  if (resource !== null && !isMcpResource(resource)) return refuse("invalid_target", "resource must be this server's MCP endpoint");
  return db.transaction((tx) =>
    grantType === "authorization_code"
      ? redeemCode(tx, { code: form.get("code") ?? "", verifier: form.get("code_verifier") ?? "", clientId, redirectUri: form.get("redirect_uri") }, now)
      : rotateRefreshToken(tx, { token: form.get("refresh_token") ?? "", clientId }, now),
  );
}

// ---------------------------------------------------------------------------
// The bearer token of an MCP request
// ---------------------------------------------------------------------------

export type BearerIdentity = {
  actor: Extract<Actor, { kind: "staff" }>;
  grantId: string;
  clientId: string;
  clientName: string;
  user: { id: string; name: string | null; locale: Locale; roleKey: RoleKey };
};

type BearerRow = {
  grant_id: string;
  granted_at: string | Date;
  last_used_at: string | Date | null;
  client_id: string;
  client_name: string;
  user_id: string;
  name: string | null;
  locale: Locale;
  role_key: RoleKey;
  permissions: string[] | null;
};

/**
 * The staff member of the grant `grantId` selects, read fresh (one query): the grant is not
 * revoked, carries today's scope and is bound to this MCP endpoint, the user is an active staff
 * account with MFA enrolled, and the permissions are the role's as they are now. Else no row.
 */
async function readGrant(db: DbOrTx, grantId: SQL): Promise<BearerRow | undefined> {
  return rowsOf<BearerRow>(
    await db.execute(sql`
      select g.id as grant_id, g.created_at as granted_at, g.last_used_at, c.id as client_id, c.name as client_name,
             u.id as user_id, u.name, u.locale, u.role_key, r.permissions
      from oauth_grants g
      join oauth_clients c on c.id = g.client_id
      join users u on u.id = g.user_id
      join roles r on r.key = u.role_key
      where g.id = ${grantId}
        and g.revoked_at is null and g.resource = ${mcpResource()} and g.scope = ${MCP_SCOPE}
        and u.status = 'active' and u.audience = 'staff' and u.mfa_enrolled_at is not null`),
  )[0];
}

/** The staff member behind an unexpired access token (`readGrant`); anything else is `null`. */
export async function resolveAccessToken(db: DbOrTx, token: string, now: Date = new Date()): Promise<BearerIdentity | null> {
  if (!token) return null;
  const row = await readGrant(db, sql`(select grant_id from oauth_tokens where token_hash = ${sha256(token)} and kind = 'access' and expires_at > ${now.toISOString()}::timestamptz)`);
  if (!row) return null;
  if (!row.last_used_at || now.getTime() - new Date(row.last_used_at).getTime() >= TOUCH_MS) {
    await db.update(oauthGrants).set({ lastUsedAt: now }).where(eq(oauthGrants.id, row.grant_id));
  }
  return identityOf(row);
}

/**
 * The staff member of a connection, for what a connection handed out (its photo upload link): the
 * checks of `resolveAccessToken` without a token, and `CONNECT_PERMISSION`.
 */
export async function resolveGrant(db: DbOrTx, grantId: string): Promise<BearerIdentity | null> {
  const row = UUID.test(grantId) ? await readGrant(db, sql`${grantId}::uuid`) : undefined;
  const identity = row ? identityOf(row) : null;
  return identity && actorHasPermission(identity.actor, CONNECT_PERMISSION) ? identity : null;
}

function identityOf(row: BearerRow): BearerIdentity {
  return {
    // The consent needed a session that had passed MFA, so the grant's creation stands for `mfaAt`.
    actor: { kind: "staff", userId: row.user_id, roleKey: row.role_key, permissions: new Set((row.permissions ?? []) as Permission[]), mfaAt: new Date(row.granted_at) },
    grantId: row.grant_id,
    clientId: row.client_id,
    clientName: row.client_name,
    user: { id: row.user_id, name: row.name, locale: row.locale, roleKey: row.role_key },
  };
}
