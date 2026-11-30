/**
 * `POST /api/oauth/token` (form-encoded): the token endpoint of the Claude connector.
 * `authorization_code` with the PKCE verifier, or `refresh_token` (rotated on every use).
 */
import { getAppDb } from "@/lib/ctx";
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { exchangeToken, mcpEnabled } from "@/modules/platform/oauth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store", pragma: "no-cache" };
const LIMIT = { limit: 60, windowSeconds: 60 };

export async function POST(request: Request): Promise<Response> {
  const db = await getAppDb();
  if (!(await mcpEnabled(db))) return new Response(null, { status: 404 });
  if (Number(request.headers.get("content-length") ?? 0) > 16_384) return new Response(null, { status: 413 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const verdict = await rateLimit(db, { key: `oauth_token:ip:${ip}`, ...LIMIT });
  if (!verdict.ok) return rateLimitResponse(verdict.retryAfterSeconds);
  const result = await exchangeToken(db, new URLSearchParams(await request.text()));
  if (!result.ok) return Response.json({ error: result.error, error_description: result.description }, { status: result.status, headers: NO_STORE });
  return Response.json(result.body, { status: 200, headers: NO_STORE });
}
