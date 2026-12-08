/**
 * crm's transactional templates (crm spec 4.4, rules 3.21 and 3.50). Registry keys and
 * `email_templates.slug` values: `crm.confirm_resubscribe`, `crm.preference_link` and R3
 * `crm.inbox_reply` with `crm.staff_mail`. Copy lives in crm's catalogue under `crm.email.<name>.<slot>`.
 */
import { defineTemplate } from "../define";
import { ConfirmResubscribe, ConfirmResubscribeProps, confirmResubscribeSlots } from "./confirm-resubscribe";
import { InboxReply, InboxReplyProps, inboxReplySlots } from "./inbox-reply";
import { PreferenceLink, PreferenceLinkProps, preferenceLinkSlots } from "./preference-link";
import { StaffMail, StaffMailProps, staffMailSlots } from "./staff-mail";

export const templates = [
  defineTemplate({
    name: "confirm_resubscribe",
    component: ConfirmResubscribe,
    props: ConfirmResubscribeProps,
    slots: confirmResubscribeSlots,
    sample: { purpose: "newsletter", firstName: "Sofie", preferencesUrl: "https://beam.example.com/api/public/preferences?t=sample-token" },
  }),
  defineTemplate({
    name: "preference_link",
    component: PreferenceLink,
    props: PreferenceLinkProps,
    slots: preferenceLinkSlots,
    sample: { firstName: "Sofie", preferencesUrl: "https://beam.example.com/api/public/preferences?t=sample-token" },
  }),
  defineTemplate({
    name: "inbox_reply",
    component: InboxReply,
    props: InboxReplyProps,
    slots: inboxReplySlots,
    sample: { subject: "Question about my sauna booking", body: "Hello Sofie,\n\nThank you for your message. Your booking is confirmed.\n\nKind regards,\nBEAM" },
  }),
  defineTemplate({
    name: "staff_mail",
    component: StaffMail,
    props: StaffMailProps,
    slots: staffMailSlots,
    sample: { subject: "Your visit on Friday", body: "Hello Sofie,\n\nWe look forward to seeing you.\n\nKind regards,\nBEAM" },
  }),
];
