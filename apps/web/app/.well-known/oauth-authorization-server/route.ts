/** `GET /.well-known/oauth-authorization-server` (RFC 8414): where and how the Claude connector signs staff in. */
import { authorizationServerMetadata, mcpEnabled } from "@/modules/platform/oauth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  if (!(await mcpEnabled())) return new Response(null, { status: 404 });
  return Response.json(authorizationServerMetadata(), { headers: { "cache-control": "no-store" } });
}
