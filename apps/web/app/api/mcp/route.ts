/**
 * `/api/mcp`: the MCP endpoint of the Claude connector (Streamable HTTP, POST only; GET and
 * DELETE answer 405). Everything is in `modules/platform/mcp/protocol.ts`. With the flag
 * `ff_platform_mcp_connector` off every method answers 404.
 */
import { handleMcp } from "@/modules/platform/mcp/protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handleMcp;
export const POST = handleMcp;
export const DELETE = handleMcp;
