"use server";
/** Guests of an event finding each other: the guest's own card, asks and answers; staff hide a card. */
import { z } from "zod";
import { ForbiddenError } from "@beam/core/errors";
import { action } from "@/lib/action";
import type { Ctx } from "@/lib/ctx";
import { answerConnection, requestConnection, saveCard, setCardHidden } from "../server/networking";

const me = (ctx: Ctx): string => {
  if (ctx.actor.kind !== "customer") throw new ForbiddenError("forbidden: customer");
  return ctx.actor.personId;
};

const CardInput = z.object({
  sessionId: z.uuid(),
  optIn: z.boolean(),
  headline: z.string().trim().max(140).default(""),
  lookingFor: z.string().trim().max(200).default(""),
  topics: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  sharesEmail: z.boolean().default(true),
  sharesPhone: z.boolean().default(false),
});

export const saveMyNetworkingCard = action({ name: "booking.networking_card", audience: "customer", input: CardInput }, async (ctx, { sessionId, optIn, ...card }) => {
  await saveCard(ctx, me(ctx), { sessionId, optIn, card });
});

export const askToConnect = action(
  { name: "booking.networking_ask", audience: "customer", input: z.object({ sessionId: z.uuid(), otherPersonId: z.uuid() }), rateLimit: (_i, { ip }) => ({ route: "commerce", ip }) },
  async (ctx, input) => requestConnection(ctx, me(ctx), input),
);

export const answerToConnect = action({ name: "booking.networking_answer", audience: "customer", input: z.object({ connectionId: z.uuid(), accept: z.boolean() }) }, async (ctx, input) => {
  await answerConnection(ctx, me(ctx), input);
});

export const hideNetworkingCard = action(
  { name: "booking.networking_hide", audience: "staff", permission: "bookings.write", input: z.object({ personId: z.uuid(), hidden: z.boolean() }), audit: { entityType: "person", entityId: (i) => i.personId } },
  async (ctx, input) => {
    await setCardHidden(ctx, input.personId, input.hidden);
  },
);
