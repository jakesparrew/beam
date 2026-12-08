/** The whole "Continue with Google" round trip through Auth.js, with Google's two endpoints faked. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createTestDb, makePerson, makeUser } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { activityEvents, authAccounts, authSessions, persons, users } from "@beam/db/schema";

process.env.AUTH_SECRET = "test-auth-secret";
process.env.AUTH_GOOGLE_ID = "test-client";
process.env.AUTH_GOOGLE_SECRET = "test-secret";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: () => Promise.resolve({ get: () => undefined }), headers: () => Promise.resolve(new Headers()) }));

const { handlers } = await import("./auth-js");
const { createAuthSession } = await import("./auth");
const { and, eq, setAppDb } = await import("./ctx");
const { resetRuntime } = await import("./testing");

type Claims = { sub: string; email: string; email_verified?: boolean; hd?: string; given_name?: string; family_name?: string };

const ORIGIN = "http://localhost:3010";
const SESSION = "authjs.session-token";
let handle: DbHandle;
let claims: Claims;
let n = 0;
const uid = () => `g-${Date.now()}-${++n}`;

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } });

beforeAll(async () => {
  handle = await createTestDb();
  setAppDb(handle.db);
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.endsWith("/.well-known/openid-configuration")) {
      return Promise.resolve(
        json({
          issuer: "https://accounts.google.com",
          authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
          token_endpoint: "https://oauth2.googleapis.com/token",
          userinfo_endpoint: "https://openidconnect.googleapis.com/v1/userinfo",
          jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
          id_token_signing_alg_values_supported: ["RS256"],
        }),
      );
    }
    if (url === "https://oauth2.googleapis.com/token") {
      const now = Math.floor(Date.now() / 1000);
      const idToken = [b64({ alg: "RS256", typ: "JWT" }), b64({ iss: "https://accounts.google.com", aud: "test-client", iat: now, exp: now + 3600, ...claims }), "c2ln"].join(".");
      return Promise.resolve(json({ access_token: "secret-access-token", token_type: "Bearer", expires_in: 3600, id_token: idToken }));
    }
    return Promise.reject(new Error(`unexpected request to ${url}`));
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  resetRuntime();
  await handle.close();
});
beforeEach(() => {
  claims = { sub: uid(), email: `${uid()}@gmail.com`, email_verified: true };
});

/** Walks the button and Google's answer like a browser would. */
async function signInWithGoogle(opts: { next?: string; session?: string } = {}) {
  const jar = new Map<string, string>(opts.session ? [[SESSION, opts.session]] : []);
  const call = async (path: string, body?: URLSearchParams) => {
    const req = new Request(`${ORIGIN}/api/auth${path}`, {
      method: body ? "POST" : "GET",
      headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
      ...(body ? { body } : {}),
    });
    const res = await (body ? handlers.POST : handlers.GET)(req as never);
    for (const c of res.headers.getSetCookie()) {
      const [pair = ""] = c.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    return res;
  };
  const { csrfToken } = (await (await call("/csrf")).json()) as { csrfToken: string };
  const start = await call("/signin/google", new URLSearchParams({ csrfToken, callbackUrl: `${ORIGIN}${opts.next ?? "/nl/account"}` }));
  const google = new URL(start.headers.get("location")!);
  const back = await call(`/callback/google?${new URLSearchParams({ code: "code", state: google.searchParams.get("state") ?? "" }).toString()}`);
  const token = jar.get(SESSION);
  const [session] = token ? await handle.db.select().from(authSessions).where(eq(authSessions.sessionToken, token)) : [];
  return { google, location: back.headers.get("location")!.replace(ORIGIN, ""), userId: session?.userId ?? null };
}
const userOf = async (email: string) => (await handle.db.select().from(users).where(eq(users.email, email)))[0];
const linksOf = (sub: string) => handle.db.select().from(authAccounts).where(eq(authAccounts.providerAccountId, sub));

it("signs a new visitor up with their name and language, brings them back, and keeps no Google token", async () => {
  Object.assign(claims, { given_name: "Noor", family_name: "Peeters" });
  const r = await signInWithGoogle({ next: "/fr/checkout?sku=x" });
  expect(r.google.origin).toBe("https://accounts.google.com");
  expect(r.google.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/google`);
  expect(r.location).toBe("/fr/checkout?sku=x");
  const user = (await userOf(claims.email))!;
  expect(user).toMatchObject({ id: r.userId, audience: "customer", locale: "fr-BE" });
  const [person] = await handle.db.select().from(persons).where(eq(persons.id, user.personId!));
  expect(person).toMatchObject({ firstName: "Noor", lastName: "Peeters", email: claims.email });
  expect(await linksOf(claims.sub)).toEqual([expect.objectContaining({ userId: user.id, provider: "google", accessToken: null, idToken: null, refreshToken: null })]);
  const [event] = await handle.db.select().from(activityEvents).where(and(eq(activityEvents.personId, user.personId!), eq(activityEvents.kind, "platform.account_created")));
  expect(event!.data).toMatchObject({ method: "google" });
});

it("opens the same account again, also after the Google address changed", async () => {
  const first = await signInWithGoogle();
  expect(first.userId).not.toBeNull();
  claims.email = `${uid()}@gmail.com`;
  expect((await signInWithGoogle()).userId).toBe(first.userId);
});

it("links a Gmail or Workspace address to the existing customer account", async () => {
  for (const [email, hd] of [[`${uid()}@gmail.com`, undefined], [`${uid()}@company.example`, "company.example"]] as const) {
    const person = await makePerson(handle.db, { email });
    const user = await makeUser(handle.db, { audience: "customer", personId: person.id, email, emailVerified: new Date() });
    claims = { sub: uid(), email, email_verified: true, ...(hd ? { hd } : {}) };
    expect((await signInWithGoogle()).userId).toBe(user.id);
  }
});

it("never opens a known client's history for an address Google does not run, but lets a new one in", async () => {
  const known = await makePerson(handle.db, { email: `${uid()}@telenet.example` });
  claims.email = known.email!;
  expect(await signInWithGoogle()).toMatchObject({ location: "/nl/account/login/error?error=EmailCheck", userId: null });
  expect(await userOf(known.email!)).toBeUndefined();
  claims = { sub: uid(), email: `${uid()}@telenet.example`, email_verified: true };
  expect((await signInWithGoogle()).userId).not.toBeNull();
});

it("refuses unverified addresses, staff and disabled customers", async () => {
  claims.email_verified = false;
  expect(await signInWithGoogle()).toMatchObject({ location: "/nl/account/login/error?error=EmailCheck", userId: null });
  const staff = await makeUser(handle.db, { email: `${uid()}@gmail.com` });
  claims = { sub: uid(), email: staff.email, email_verified: true };
  expect(await signInWithGoogle({ next: "/en/account" })).toMatchObject({ location: "/en/account/login/error?error=StaffEmail", userId: null });
  const disabled = await makeUser(handle.db, { audience: "customer", status: "disabled", email: `${uid()}@gmail.com`, emailVerified: new Date() });
  claims = { sub: uid(), email: disabled.email, email_verified: true };
  expect(await signInWithGoogle()).toMatchObject({ location: "/nl/account/login/error?error=AccessDenied", userId: null });
});

it("on a shared device opens the Google user's own account, not the one still signed in", async () => {
  const other = await makeUser(handle.db, { audience: "customer" });
  const { token } = await createAuthSession(handle.db, { userId: other.id, audience: "customer", roleKey: null, now: new Date() });
  const r = await signInWithGoogle({ session: token });
  expect(r.userId).toBe((await userOf(claims.email))!.id);
  expect(r.userId).not.toBe(other.id);
  expect(await handle.db.select().from(authSessions).where(eq(authSessions.sessionToken, token))).toHaveLength(0);
});
