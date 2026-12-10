"use server";
/** "Pass the ticket on" (plan 4.2): the holder from the portal, staff from the booking page. */
import { z } from "zod";
import { action } from "@/lib/action";
import { ForbiddenError } from "@beam/core/errors";
import { transferSeat } from "../server/transfer";

const TransferInput = z.object({
  bookingId: z.uuid(),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
});

export const transferMyBooking = action(
  { name: "booking.transfer_mine", audience: "customer", input: TransferInput, rateLimit: (_i, { ip }) => ({ route: "commerce", ip }) },
  async (ctx, input) => {
    if (ctx.actor.kind !== "customer") throw new ForbiddenError("forbidden: customer");
    return transferSeat(ctx, { ...input, by: "customer", holderPersonId: ctx.actor.personId });
  },
);

export const transferBooking = action(
  { name: "booking.transfer", audience: "staff", permission: "bookings.write", input: TransferInput, audit: { entityType: "booking", entityId: (i) => i.bookingId } },
  async (ctx, input) => transferSeat(ctx, { ...input, by: "staff" }),
);
