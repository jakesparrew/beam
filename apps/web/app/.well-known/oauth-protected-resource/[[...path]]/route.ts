/**
 * `GET /.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/api/mcp`
 * (RFC 9728): which authorization server protects the MCP endpoint. Clients try the address in
 * the 401's `WWW-Authenticate`, then the path form, then the root form.
 */
import { mcpEnabled, protectedResourceMetadata } from "@/modules/platform/oauth/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ path?: string[] }> }): Promise<Response> {
  const path = ((await context.params).path ?? []).join("/");
  if ((path !== "" && path !== "api/mcp") || !(await mcpEnabled())) return new Response(null, { status: 404 });
  return Response.json(protectedResourceMetadata(), { headers: { "cache-control": "no-store" } });
}
