"use client";
/**
 * The WebinarGeek part of the event forms. Connected: a list of the broadcasts planned in
 * WebinarGeek; choosing one also fills in the link and the start and end of the form around it, so
 * both sides agree. Not connected: the link and the number, typed by hand.
 */
import { useRef } from "react";
import { FormField, Input } from "@beam/ui";

export type BroadcastChoice = { id: string; label: string; url: string | null; startsLocal: string; endsLocal: string };
export type WebinarGeekFieldLabels = { webinarGeekUrl: string; webinarGeekUrlHint: string; webinarGeekId: string; webinarGeekIdHint: string; webinarGeekPick: string; webinarGeekPickHint: string; none: string };

export function WebinarGeekFields({ choices, url = "", broadcastId = "", labels }: { choices: BroadcastChoice[]; url?: string; broadcastId?: string; labels: WebinarGeekFieldLabels }) {
  const box = useRef<HTMLDivElement>(null);
  function pick(id: string) {
    const form = box.current?.closest("form");
    const choice = choices.find((c) => c.id === id);
    if (!form || !choice) return;
    const set = (name: string, value: string | null) => {
      const field = form.elements.namedItem(name);
      if (value && field instanceof HTMLInputElement) field.value = value;
    };
    set("webinarGeekUrl", choice.url);
    set("startsAt", choice.startsLocal);
    set("endsAt", choice.endsLocal);
  }
  const known = !broadcastId || choices.some((c) => c.id === broadcastId);
  return (
    <div ref={box} className="grid gap-4 sm:grid-cols-2">
      {choices.length ? (
        <FormField label={labels.webinarGeekPick} hint={labels.webinarGeekPickHint}>
          <select name="webinarGeekBroadcastId" defaultValue={broadcastId} onChange={(e) => pick(e.target.value)} className="h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm">
            <option value="">{labels.none}</option>
            {known ? null : <option value={broadcastId}>{broadcastId}</option>}
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </FormField>
      ) : (
        <FormField label={labels.webinarGeekId} hint={labels.webinarGeekIdHint}>
          <Input name="webinarGeekBroadcastId" inputMode="numeric" maxLength={20} defaultValue={broadcastId} />
        </FormField>
      )}
      <FormField label={labels.webinarGeekUrl} hint={labels.webinarGeekUrlHint}>
        <Input name="webinarGeekUrl" type="url" inputMode="url" placeholder="https://" maxLength={2000} defaultValue={url} />
      </FormField>
    </div>
  );
}
