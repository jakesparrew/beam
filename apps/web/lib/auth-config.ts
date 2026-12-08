/**
 * Auth.js v5 configuration (runbook DR-11): the Email provider (customer magic links), Google for
 * customers when `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` are set, and database sessions. Staff password sign-in does not use the Credentials provider: platform's
 * `staffSignIn` action writes the `auth_sessions` row and sets `SESSION_COOKIE` itself.
 *
 * The magic link token is created by `requestMagicLink` (hashed like Auth.js does, so the
 * Email provider's callback can consume it), and the emailed link opens a confirmation page
 * whose button submits to `/api/auth/callback/email` (mail scanners do not submit forms).
 * The Drizzle adapter maps platform's tables; `createUser` and `createSession` are overridden
 * so a new customer gets a person (PL-12) and every session row has `audience` and
 * `absolute_expires_at`.
 */
import type { NextAuthConfig } from "next-auth";
import type { Adapter, AdapterAccount, AdapterSession, AdapterUser } from "next-auth/adapters";
import { DEFAULT_LOCALE, localeFromSegment, URL_SEGMENT, type Locale } from "@beam/core/i18n";

type Env = Readonly<Record<string, string | undefined>>;

/** `authjs.session-token`, with the `__Secure-` prefix when `APP_URL` is https. */
export function sessionCookieName(env: Env = process.env): string {
  return (env.APP_URL ?? "").startsWith("https://") ? "__Secure-authjs.session-token" : "authjs.session-token";
}

/** The session cookie shared by Auth.js (magic link) and platform's own sign-in actions. */
export const SESSION_COOKIE = sessionCookieName();

/** Whether the session cookie carries `Secure`. */
export const SESSION_COOKIE_SECURE = SESSION_COOKIE.startsWith("__Secure-");

/** The Auth.js id of the Email provider; its callback is `/api/auth/callback/email`. */
export const EMAIL_PROVIDER_ID = "email";

/** The Auth.js id of Google; its callback, registered at Google per domain, is `/api/auth/callback/google`. */
export const GOOGLE_PROVIDER_ID = "google";

/** "Continue with Google" shows only where the keys are set (one Google client serves every domain). */
export function googleSignInEnabled(env: Env = process.env): boolean {
  return Boolean(env.AUTH_GOOGLE_ID?.trim() && env.AUTH_GOOGLE_SECRET?.trim());
}

/**
 * Demo only: `DEV_SKIP_MFA=1` with `APP_ENV=local` or `preview` (the demo deployment, fake data and
 * fake providers) lets a staff password sign-in skip the TOTP step and shows the one-click demo
 * customer login. Never honoured on staging or production; `configProblems` reports the flag there.
 */
export function devSkipMfa(env: Env = process.env): boolean {
  return env.DEV_SKIP_MFA === "1" && (env.APP_ENV === "local" || env.APP_ENV === "preview");
}

/** Magic links are valid 15 minutes (PL-11). */
export const MAGIC_LINK_MINUTES = 15;

/** The locale of a callback URL such as `/fr/account` (PL-12 uses the URL locale). */
export function localeOfPath(path: string | null | undefined): Locale {
  const seg = (path ?? "").replace(/^https?:\/\/[^/]+/, "").split("/")[1];
  return localeFromSegment(seg) ?? DEFAULT_LOCALE;
}

/** A cookie reader over a raw `Cookie` header (for `site.readReferralCode`). */
export function cookieReader(header: string | null): { get(name: string): { value: string } | undefined } {
  const map = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const value = part.slice(i + 1).trim();
    try {
      map.set(part.slice(0, i).trim(), decodeURIComponent(value));
    } catch {
      map.set(part.slice(0, i).trim(), value); // another site's malformed cookie must not break sign-in
    }
  }
  return { get: (name) => (map.has(name) ? { value: map.get(name)! } : undefined) };
}

/** The Auth.js configuration for one request (lazy init, so the request's locale is known). */
export async function buildAuthConfig(request?: Request): Promise<NextAuthConfig> {
  // Loaded lazily: `proxy.ts` imports this file for `SESSION_COOKIE` and must stay free of database code.
  const [{ DrizzleAdapter }, { default: Google }, { authAccounts, authSessions, authVerificationTokens, users }, { getAppDb }] = await Promise.all([
    import("@auth/drizzle-adapter"),
    import("next-auth/providers/google"),
    import("@beam/db/schema"),
    import("./ctx"),
  ]);
  const db = await getAppDb();
  const url = request ? new URL(request.url) : null;
  const requestCookies = cookieReader(request?.headers.get("cookie") ?? null);
  // Google's answer carries no callbackUrl; Auth.js kept it in this cookie.
  const callbackUrl =
    url?.searchParams.get("callbackUrl") ?? (requestCookies.get("__Secure-authjs.callback-url") ?? requestCookies.get("authjs.callback-url"))?.value ?? null;
  const viaGoogle = url?.pathname === `/api/auth/callback/${GOOGLE_PROVIDER_ID}`;
  const locale = localeOfPath(callbackUrl);
  const seg = URL_SEGMENT[locale];
  const base = DrizzleAdapter(db as never, {
    usersTable: users,
    accountsTable: authAccounts,
    sessionsTable: authSessions,
    verificationTokensTable: authVerificationTokens,
  } as never);

  const adapter: Adapter = {
    ...base,
    async createUser(user: AdapterUser & { firstName?: string; lastName?: string }): Promise<AdapterUser> {
      const { createCustomerAccount } = await import("./auth");
      const created = await createCustomerAccount(db, {
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        method: viaGoogle ? "google" : "magic_link",
        locale,
        cookies: requestCookies,
        searchParams: url?.searchParams,
      });
      return { id: created.userId, email: created.email, emailVerified: user.emailVerified ?? new Date(), name: null, image: null };
    },
    async createSession(session: { sessionToken: string; userId: string; expires: Date }): Promise<AdapterSession> {
      const { insertCustomerSession } = await import("./auth");
      const row = await insertCustomerSession(db, {
        sessionToken: session.sessionToken,
        userId: session.userId,
        ip: request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
        userAgent: request?.headers.get("user-agent") ?? null,
        method: viaGoogle ? "google" : "magic_link",
      });
      return { sessionToken: row.sessionToken, userId: row.userId, expires: row.expires };
    },
    // Auth.js attaches a new Google account to whoever is still signed in on this browser. On a
    // shared device that is someone else, so a Google sign-in always ends the old session first.
    async getSessionAndUser(sessionToken: string) {
      if (!viaGoogle) return (await base.getSessionAndUser?.(sessionToken)) ?? null;
      await base.deleteSession?.(sessionToken);
      return null;
    },
    // Only who they are: BEAM never calls Google on a customer's behalf, so no Google token is kept.
    async linkAccount({ userId, type, provider, providerAccountId }: AdapterAccount) {
      await base.linkAccount?.({ userId, type, provider, providerAccountId });
    },
  };

  return {
    adapter,
    secret: process.env.AUTH_SECRET,
    trustHost: true,
    session: { strategy: "database", maxAge: 90 * 24 * 3600, updateAge: 300 },
    cookies: { sessionToken: { name: SESSION_COOKIE, options: { httpOnly: true, sameSite: "lax", path: "/", secure: SESSION_COOKIE_SECURE } } },
    pages: { signIn: `/${seg}/account/login`, verifyRequest: `/${seg}/account/login/check-email`, error: `/${seg}/account/login/error` },
    providers: [
      {
        id: EMAIL_PROVIDER_ID,
        type: "email",
        name: "Email",
        maxAge: MAGIC_LINK_MINUTES * 60,
        // Links are created and sent by `requestMagicLink` (a job, never a direct Resend call).
        sendVerificationRequest: () => Promise.resolve(),
        normalizeIdentifier: (identifier: string) => identifier.trim().toLowerCase(),
      },
      ...(googleSignInEnabled()
        ? [
            Google({
              clientId: process.env.AUTH_GOOGLE_ID,
              clientSecret: process.env.AUTH_GOOGLE_SECRET,
              checks: ["pkce", "state"],
              authorization: { params: { prompt: "select_account" } },
              // An existing customer keeps one account: `googleSignInProblem` below decides when that is safe.
              allowDangerousEmailAccountLinking: true,
              profile: (p) => ({ id: p.sub, email: p.email, firstName: p.given_name, lastName: p.family_name }),
            }),
          ]
        : []),
    ],
    callbacks: {
      // PL-12 and PL-14: a staff email never becomes a customer session; disabled users cannot sign in.
      async signIn({ user, account, profile }) {
        const row = user as Partial<{ audience: string; status: string }>;
        // A Google account we have not seen: `user` is what Google says, not our row.
        if (account?.provider === GOOGLE_PROVIDER_ID && !row.audience) {
          const { googleSignInProblem } = await import("./auth");
          const problem = await googleSignInProblem(db, profile ?? {});
          return problem ? `/${seg}/account/login/error?error=${problem}` : true;
        }
        if (row.audience === "staff") return `/${seg}/account/login/error?error=StaffEmail`;
        if (row.status === "disabled") return `/${seg}/account/login/error?error=AccessDenied`;
        return true;
      },
      redirect({ url: target, baseUrl }) {
        if (target.startsWith("/")) return `${baseUrl}${target}`;
        try {
          if (new URL(target).origin === baseUrl) return target;
        } catch {
          // fall through
        }
        return `${baseUrl}/${seg}/account`;
      },
    },
  };
}

