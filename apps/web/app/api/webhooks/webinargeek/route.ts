/**
 * The WebinarGeek webhook (docs/plan/07-events-webinars.md section 5): one line over platform's
 * `handleWebhook()`. WebinarGeek signs the raw body as `Signature: sha256=<hex>` with the secret of
 * the webhook (`WEBINARGEEK_WEBHOOK_SECRET`). Only the broadcast ids are stored: the handler reads the
 * broadcast again through the API, so no personal data of the delivery is kept. WebinarGeek checks
 * the address with a HEAD request before it accepts it.
 */
import { createHash } from "node:crypto";
import { verifyWebhookSignature } from "@beam/integrations/webhook";
import { handleWebhook } from "@/lib/webhooks";
import { broadcastIdsIn } from "@/modules/webinar/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function HEAD(): Response {
  return new Response(null, { status: 200 });
}

export function POST(req: Request): Promise<Response> {
  return handleWebhook(req, {
    provider: "webinargeek",
    verify: (raw, headers) => {
      const secret = process.env.WEBINARGEEK_WEBHOOK_SECRET;
      if (!secret || !verifyWebhookSignature(raw, secret, headers.get("signature"))) return Promise.resolve({ ok: false });
      return Promise.resolve({ ok: true, externalEventId: createHash("sha256").update(raw).digest("hex"), payload: { broadcastIds: broadcastIdsIn(JSON.parse(raw)) } });
    },
  });
}
