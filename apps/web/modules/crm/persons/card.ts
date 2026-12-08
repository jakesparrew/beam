"use server";
/** One client as a card for the back-office pop-up (`?card` links). */
import type { ReactElement } from "react";
import { z } from "zod";
import { ForbiddenError } from "@beam/core/errors";
import { action } from "@/lib/action";
import { PersonCard } from "../ui/person-card";

export const loadPersonCard = action(
  { name: "crm.load_person_card", audience: "staff", permission: "persons.read", input: z.object({ personId: z.uuid() }), audit: false },
  async (ctx, input): Promise<ReactElement> => {
    if (ctx.actor.kind !== "staff") throw new ForbiddenError("forbidden: staff");
    return PersonCard({ db: ctx.tx, actor: ctx.actor, personId: input.personId });
  },
);
