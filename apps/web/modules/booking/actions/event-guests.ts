"use server";
/**
 * booking server actions, area `event-guests`: what staff do with the guests of an event as a
 * group. `messageEventGuests` mails everyone holding a seat (a service mail, so also people
 * without marketing consent: it is about the event they booked). Staff with `bookings.write`.
 */
import { z } from "zod";
import { action } from "@/lib/action";
import { messageGuests } from "../server/event-guests";

const MessageInput = z.object({ sessionId: z.uuid(), subject: z.string().trim().min(1).max(150), body: z.string().trim().min(1).max(5000) });

export const messageEventGuests = action(
  { name: "booking.message_event_guests", audience: "staff", permission: "bookings.write", input: MessageInput, audit: { entityType: "session", entityId: (i) => i.sessionId } },
  async (ctx, input): Promise<{ sent: number }> => messageGuests(ctx, input),
);
