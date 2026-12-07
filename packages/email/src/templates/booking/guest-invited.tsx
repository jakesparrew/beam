/**
 * `booking.guest_invited` (booking spec R56): a guest row with an email became `confirmed`. Names
 * the owner by first name only, the session and the guest's own check-in QR (inline attachment
 * `checkin-qr.png`). No marketing consent is implied.
 */
import { z } from "zod";
import { detailLabel, EmailButton, EmailDetails, EmailHeading, EmailLayout, EmailText } from "../../layout";
import type { TemplateComponentProps } from "../define";
import { CheckinQr, VisitInfo } from "./booking-confirmed";

export const GuestInvitedProps = z.object({
  title: z.string().min(1),
  date: z.string().min(1),
  url: z.string().url(),
  /** The owner's first name only. */
  ownerFirstName: z.string().min(1),
  /** Day and night sessions: the "Your visit" page. */
  visitUrl: z.string().url().optional(),
});

export function GuestInvited({ title, date, url, visitUrl, copy, locale }: TemplateComponentProps<typeof GuestInvitedProps>) {
  return (
    <EmailLayout locale={locale} preheader={copy.intro} hero={"space"}>
      <EmailHeading>{copy.heading}</EmailHeading>
      <EmailText>{copy.intro}</EmailText>
      <EmailDetails rows={[{ label: detailLabel(locale, "session"), value: title }, { label: detailLabel(locale, "when"), value: date, strong: true }]} />
      <CheckinQr caption={copy.qr ?? ""} />
      {visitUrl ? <VisitInfo url={visitUrl} text={copy.visit} cta={copy.visit_cta} locale={locale} /> : null}
      <EmailButton href={url} locale={locale}>
        {copy.cta}
      </EmailButton>
    </EmailLayout>
  );
}
