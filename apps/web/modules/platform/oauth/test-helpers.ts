/**
 * Test helpers of the Claude connector: the flag, a PKCE pair, a staff member whose role holds
 * exactly the given permissions, and a complete connection (client, consent, tokens).
 */
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@beam/db";
import { featureFlags, roles, type RoleKey } from "@beam/db/schema";
import { makeUser } from "@beam/db/testing";
import { eq } from "@/lib/ctx";
import { clearFlagCache } from "@/lib/flags";
import { checkAuthorizeRequest, createGrant, exchangeToken, MCP_FLAG, registerClient, type AuthorizeParams } from "./server";

export const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

export async function setConnectorFlag(db: Db, state: "on" | "off" | "testers"): Promise<void> {
  await db.insert(featureFlags).values({ key: MCP_FLAG, state }).onConflictDoUpdate({ target: featureFlags.key, set: { state } });
  clearFlagCache();
}

export function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

/** A staff user in `roleKey`, whose role is set to exactly `permissions`. */
export async function staffWith(db: Db, permissions: readonly string[], roleKey: RoleKey = "marketing") {
  const user = await makeUser(db, { roleKey });
  await db.update(roles).set({ permissions: [...permissions] }).where(eq(roles.key, roleKey));
  return user;
}

export async function newClient(db: Db, redirectUris: string[] = [REDIRECT], name = "Claude"): Promise<string> {
  const result = await registerClient(db, { client_name: name, redirect_uris: redirectUris });
  if (!result.ok) throw new Error(result.error);
  return result.client.client_id as string;
}

export const authorizeParams = (clientId: string, challenge: string, extra: AuthorizeParams = {}): AuthorizeParams => ({
  client_id: clientId,
  redirect_uri: REDIRECT,
  response_type: "code",
  code_challenge: challenge,
  code_challenge_method: "S256",
  state: "state-123",
  ...extra,
});

/** The consent of `userId` for `clientId`: the code as the client receives it, and the grant. */
export async function consent(db: Db, input: { clientId: string; userId: string; challenge: string; now?: Date; redirectUri?: string }) {
  const check = await checkAuthorizeRequest(db, authorizeParams(input.clientId, input.challenge, input.redirectUri ? { redirect_uri: input.redirectUri } : {}));
  if (check.kind !== "consent") throw new Error(`no consent: ${check.kind}`);
  const { grantId, redirectTo } = await createGrant(db, { request: check.request, userId: input.userId }, input.now ?? new Date());
  return { grantId, code: new URL(redirectTo).searchParams.get("code")! };
}

export const tokenForm = (fields: Record<string, string>) => new URLSearchParams(fields);

/** Registers a client, consents as a new staff member with `permissions` and redeems the code. */
export async function connect(db: Db, permissions: readonly string[] = ["email.write", "persons.read", "reports.read"], roleKey: RoleKey = "marketing") {
  const user = await staffWith(db, permissions, roleKey);
  const clientId = await newClient(db);
  const { verifier, challenge } = pkce();
  const { grantId, code } = await consent(db, { clientId, userId: user.id, challenge });
  const tokens = await exchangeToken(db, tokenForm({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT }));
  if (!tokens.ok) throw new Error(tokens.error);
  return { user, clientId, grantId, accessToken: tokens.body.access_token, refreshToken: tokens.body.refresh_token };
}
