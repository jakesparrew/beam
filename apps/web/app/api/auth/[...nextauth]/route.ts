/**
 * Auth.js routes (platform spec 4.4): the callbacks of magic links and Google, and the
 * sign-out page. Database sessions; staff password sign-in does not pass through here (DR-11).
 */
import { handlers } from "@/lib/auth-js";

export const runtime = "nodejs";

export const { GET, POST } = handlers;
