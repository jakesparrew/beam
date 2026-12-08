"use server";
/** One email as a card for the back-office pop-up: the same card as `/admin/email/messages/[id]`. */
import type { ReactElement } from "react";
import { z } from "zod";
import { ForbiddenError } from "@beam/core/errors";
import { action } from "@/lib/action";
import { MessageCard } from "./ui/message-card";

export const loadMessageCard = action(
  { name: "email.load_message_card", audience: "staff", permission: "email.write", input: z.object({ messageId: z.uuid() }), audit: false },
  async (ctx, input): Promise<ReactElement> => {
    if (ctx.actor.kind !== "staff") throw new ForbiddenError("forbidden: staff");
    return MessageCard({ db: ctx.tx, actor: ctx.actor, messageId: input.messageId });
  },
);
