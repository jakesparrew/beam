import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import withSerwistInit from "@serwist/next";
import { config } from "dotenv";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const here = path.dirname(fileURLToPath(import.meta.url));
// Environment lives in the repo root (.env.local), shared by all apps and packages.
config({ path: [path.join(here, "../../.env.local"), path.join(here, "../../.env")], quiet: true });

/** Host of APP_URL; Server Actions accept only this origin (PL-71). */
function appHost(): string | null {
  try {
    return process.env.APP_URL ? new URL(process.env.APP_URL).host : null;
  } catch {
    return null;
  }
}

// Static security headers (PL-67). The per-request CSP with its nonce is set by proxy.ts
// through lib/csp.ts, because a nonce cannot be static.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const host = appHost();

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript sources (DR-17).
  transpilePackages: ["@beam/config", "@beam/core", "@beam/db", "@beam/email", "@beam/integrations", "@beam/ui"],
  // Native or large server-only packages stay external; mjml is resolvable thanks to W0-0 (DR-17).
  serverExternalPackages: ["pg", "@electric-sql/pglite", "mjml"],
  outputFileTracingRoot: path.join(here, "../.."),
  // pdfkit (under @react-pdf/renderer) loads its standard fonts by a computed path that file
  // tracing cannot see: without them every PDF fails, and the failed font load crashed the
  // server process on Vercel ("Cannot find module .../standard-fonts/Helvetica.cjs").
  outputFileTracingIncludes: { "/**": ["../../node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/standard-fonts/**", "../../node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/data/**"] },
  typedRoutes: true,
  poweredByHeader: false,
  // `proxy.ts` removes the closing slash itself, so an old beam.be address (`/sessies/`) reaches its
  // new page in one redirect instead of two.
  skipTrailingSlashRedirect: true,
  // ponytail: the in-build type check runs out of memory on Vercel's 8 GB build machine (exit 137);
  // `pnpm typecheck` covers it before every push. Drop this on a larger build machine.
  typescript: { ignoreBuildErrors: true },
  experimental: {
    // 6 MB: email images may be 5 MB and the forms CSV import takes up to 2 MB; the default is 1 MB.
    serverActions: { allowedOrigins: host ? [host] : [], bodySizeLimit: "6mb" },
    // `@beam/ui` and `radix-ui` are barrels of client components: without this, a page importing
    // one of them ships all of them (every radix primitive, cmdk, sonner, the admin shell) in its
    // first-load JavaScript (site rule 51, 120 KB budget on the public pages).
    optimizePackageImports: ["@beam/ui", "radix-ui"],
  },
  headers: () => Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
};

// Optional plugins, applied only when their source file exists, so the packages that
// write them (site: app/sw.ts; platform-P6: lib/i18n.ts) need no change to this frozen file.
type Plugin = (config: NextConfig) => NextConfig;
const plugins: Plugin[] = [];

if (existsSync(path.join(here, "lib/i18n.ts"))) {
  plugins.push(createNextIntlPlugin("./lib/i18n.ts"));
}

if (existsSync(path.join(here, "app/sw.ts"))) {
  plugins.push(
    withSerwistInit({
      swSrc: "app/sw.ts",
      swDest: "public/sw.js",
      disable: process.env.NODE_ENV === "development",
    }),
  );
}

// Not wrapped with withSentryConfig until a SENTRY_AUTH_TOKEN exists (DR-15).
export default plugins.reduce((acc, plugin) => plugin(acc), nextConfig);
