/**
 * Platform timeline events (platform spec 4.7). Staff sign-ins are audit rows, not events.
 * Facade read by `pnpm gen:indexes`.
 */
import { z } from "zod";
import { defineEvent } from "@/lib/events";

export const events = [
  defineEvent({
    kind: "platform.account_created",
    subject: "person",
    data: z.object({ user_id: z.string().uuid(), method: z.enum(["magic_link", "google", "booking_flow"]) }),
  }),
  defineEvent({
    kind: "platform.signed_in",
    subject: "person",
    data: z.object({ method: z.enum(["magic_link", "password", "google"]) }),
  }),
  defineEvent({
    kind: "platform.password_set",
    subject: "person",
    data: z.object({}),
  }),
];
