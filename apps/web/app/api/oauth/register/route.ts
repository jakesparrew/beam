/**
 * `POST /api/oauth/register`: dynamic client registration (RFC 7591) for the Claude connector.
 * Open by design (a client registers before anyone signs in), so it is limited per IP and only
 * ever creates a public client: no secret, `https` or loopback redirect URIs.
 */
import { getAppDb } from "@/lib/ctx";
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { mcpEnabled, registerClient } from "@/modules/platform/oauth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
/** Claude registers from Anthropic's servers, so one IP stands for many people. */
const LIMIT = { limit: 30, windowSeconds: 3600 };

export async function POST(request: Request): Promise<Response> {
  const db = await getAppDb();
  if (!(await mcpEnabled(db))) return new Response(null, { status: 404 });
  if (Number(request.headers.get("content-length") ?? 0) > 16_384) return new Response(null, { status: 413 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const verdict = await rateLimit(db, { key: `oauth_register:ip:${ip}`, ...LIMIT });
  if (!verdict.ok) return rateLimitResponse(verdict.retryAfterSeconds);
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "invalid_client_metadata", error_description: "the body is not JSON" }, { status: 400, headers: NO_STORE });
  }
  const result = await registerClient(db, raw);
  if (!result.ok) return Response.json({ error: result.error, error_description: result.description }, { status: 400, headers: NO_STORE });
  return Response.json(result.client, { status: 201, headers: NO_STORE });
}
