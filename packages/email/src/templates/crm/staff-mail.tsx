/**
 * `crm.staff_mail`: a first message staff write to a client ("Send an email" in the back-office).
 * It looks like the inbox reply, without `Re:` in its subject. Copy: `crm.email.staff_mail.<slot>`.
 */
export { InboxReply as StaffMail, InboxReplyProps as StaffMailProps } from "./inbox-reply";

export const staffMailSlots = {
  subject: "crm.email.staff_mail.subject",
  preheader: "crm.email.staff_mail.preheader",
  footer: "crm.email.staff_mail.footer",
} as const;
