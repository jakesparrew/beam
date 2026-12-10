# Events and webinars phase (plan of 2026-12-08)

The user's brief: one complete system for events and webinars. Registrations, optional tickets,
attendee lists, people connecting with each other, and everything a person does tracked on their
client record (including how long they watch a webinar), working together with the rest of the app.
Webinars run on WebinarGeek through its API (the token follows later). Events are BEAM's own.

Rule: where this file and the older plan disagree (`modules/webinar.md` decisions 11 and 13,
`modules/booking.md` R64), this file wins. `06-owner-requirements.md` items 6 and 7 are part of it.

## 1. The idea in five lines

1. An event or webinar is one record (a `sessions` row of kind `event`); a registration is one seat
   (a `bookings` row). That already exists, with tickets, payment, QR code and waiting list.
2. A webinar is an event whose room is WebinarGeek. BEAM registers the person there and gets a
   personal watch link back.
3. After the broadcast BEAM pulls each person's results from WebinarGeek and stores them in the
   tracking tables the switched-off webinar module already has. The existing timeline events,
   journeys, audience fields and reports then work without a second copy.
4. Events get what they still miss: a real guest list with door check-in, registration questions,
   messages to attendees, and attendees who can find and connect with each other.
5. Everything lands on the client record, in audiences, in automations and in one report per event.

## 2. What exists and is reused

| Piece | Where | State |
| --- | --- | --- |
| Event record: name, text, venue, capacity, start and end, artwork, materials | booking, `sessions` | live |
| Ticket types: price, own capacity, member-only, sales window, max per order, a name per ticket | booking, `ticket_types` | built; no event on the demo uses one yet |
| Free and paid registration without an account, Stripe, invoice, member discount | booking flow, commerce | live |
| Ticket with QR and check-in code, check-in desk | `bookings`, `/admin/bookings/checkin` | live, made for day and night sessions |
| Waiting list with offers; places held for hosts, speakers and partners | booking | live |
| Event page on the site: date, place, price, tickets | site, page kind `event` | live; no event structured data for Google yet |
| Reminders 7 days, 3 days and 3 hours before; follow-up and offer journeys | automation seeds `events.ts` | reminders live, follow-ups draft |
| Registering a booked seat in WebinarGeek with our own id; personal watch link on the booking | job `bookings.register_webinargeek`, `@beam/integrations/webinargeek` | built; runs on a fake until the token exists |
| Tracking model for webinars: registrations, watch time per mode (live, replay, on demand), polls, CTA clicks, questions; 12 timeline event kinds; 11 behaviour journeys; audience fields; report with funnel, sources, polls, CTAs and conversion; KPIs for the marketing dashboard | webinar module (the YouTube Live build) | built and tested, switched off (`ff_webinar_portal`) |
| A click in a mail traced to the booking that follows | email attribution | live since 2026-12-08 |
| Event drafts through the Claude connector | `booking/api/events.ts` | live, prepare-only |

Not there yet: results coming back from WebinarGeek, one place for staff to run events and webinars,
a guest list made for the door, questions at registration, messages to attendees, anything that lets
attendees see or contact each other, an events card on the client record, and a report per event.

## 3. Decisions

| # | Topic | Decision | Whose call |
| --- | --- | --- | --- |
| 1 | Where a webinar lives | The sale and the seat stay in booking (`sessions`, `bookings`). The webinar module becomes the tracking side: one `webinars` row per webinar session with `provider = 'webinargeek'`, one `webinar_registrations` row per seat. | made |
| 2 | Who sends the mails | BEAM sends confirmation, reminders and follow-ups (own design, clicks tracked, one unsubscribe). BEAM registers people with WebinarGeek's `skip_confirmation_mail`; staff create no reminder mails in WebinarGeek (a new webinar there has none) and leave the draft replay mail off. The setup check in 5.1 warns when one is active. | **BEAM to confirm** |
| 3 | Paid webinars | Sold in BEAM (Stripe, invoice, member discount); WebinarGeek's own payment stays off. | made (owner requirement 5) |
| 4 | The link in our mails | Always a BEAM link (`/w/<token>`) that notes the click and forwards to the personal WebinarGeek link. The link keeps working if WebinarGeek changes it, and "clicked to join" is known at once. | made |
| 5 | Matching results to people | First on our id (`external_id` = registration id), else on email. Someone who registered on WebinarGeek directly becomes a lead in BEAM with origin "webinar". No marketing consent is created by a sync. | made |
| 6 | "Attended" | Watched 5 minutes or more live (already configurable per webinar, 1 to 60 minutes). Replay counts separately. Thresholds 15 min, 30 min, half and to the end stay as built. | made |
| 7 | Replay | Results are pulled daily for 14 days after the broadcast (per webinar adjustable). | made |
| 8 | Seeing each other | Off unless the event has networking on and the person ticks it themself, per event. Shown to confirmed attendees of that event only: first name, last initial and the card they wrote. Contact details are exchanged only after both say yes. Never for children's tickets. | **BEAM to confirm** |
| 9 | Messages between attendees | No chat. A connection request carries one short note and goes out as an email with Accept and Decline; after that people use their own channels. | made (keeps moderation and privacy small) |
| 10 | Event tickets: cancelling | Free: until the start. Paid: money back until 7 days before, after that the ticket can be passed on to someone else but not refunded. | **BEAM to decide** |
| 11 | Native YouTube Live webinars | Stay switched off. Nothing is deleted; the provider switch keeps both possible. | made |

## 4. Events (BEAM's own system)

### 4.1 One place for staff

"Events & webinars" in the menu (today `/admin/sessions/events`): upcoming, past and a month view,
with fill rate per row. An event opens with tabs:

| Tab | What it holds |
| --- | --- |
| Overview | the funnel in one line (page views if known, registered, paid, checked in, no-show), revenue, places left, waiting list, the next reminder that goes out |
| Guests | the guest list (4.3) |
| Tickets | ticket types (optional), price, sales window, member price, promo codes that apply |
| Content | texts in three languages, artwork, venue, materials, speakers, the page on the site |
| Messages | every mail this event sends (confirmation, reminders, follow-up) with its numbers, and "Message all guests" (4.5) |
| People | networking settings and who opted in (4.6) |
| Results | webinars only (section 5.4) |

"New event" and "New webinar" stay two buttons. "Duplicate to dates" makes a series (up to 26 dates),
each its own record, grouped under one name.

### 4.2 Registration and tickets

- Tickets are optional. No ticket type: one price on the event (0 = free). With ticket types: early
  bird (sales window), member price, a group ticket, an online ticket (5.6).
- A free registration is one step: email and name (phone optional), the two consent boxes unticked.
  A signed-in client registers with one click. A paid one follows the normal two-step checkout.
- Several tickets in one order, a name per ticket where the ticket type asks it. A buyer can leave
  names empty and send each guest a link to fill in their own.
- Questions at registration (optional, per event): a form from the forms module linked to the event
  (`sessions.registration_form_id`), answered once per ticket, visible on the guest list.
- Full: the waiting list, as built. Past or full: "Tell me about the next one" (stores consent for
  events and a tag for the category).
- "Can't come? Pass your ticket on": the holder enters the new person's name and email; the seat
  moves, both get a mail, the timeline of both shows it.
- Confirmation mail with the QR ticket, a calendar file and the practical information.

### 4.3 Guest list and the door

- One list per event: name, ticket type, paid or free, answers to the questions, who brought whom,
  checked in at what time. Search, filters (not yet in, checked in, cancelled, waiting list), export,
  and a print view (list or name badges).
- Door mode on a phone: scan the QR with the camera or type a name, one tap to check in, a counter
  "38 of 60 inside", add a walk-in (free or pay at the desk), undo.
- When the event ends, everyone not checked in becomes a no-show (job exists) and the journeys
  split on attended or not.

### 4.4 After the event

- Thank-you with the materials and a feedback form to those who came; "sorry we missed you" with
  the next date to no-shows. Both journeys exist as drafts and are switched on.
- Follow-up offer (first session, package) with the conversion counted: first booking and first paid
  order within 30 days after the event.

### 4.5 Message all guests

Staff write a short service message (change of room, parking, what to bring) and send it to every
confirmed guest, or only to those not yet checked in. It is a service mail (no marketing consent
needed, no tracking), it shows on each timeline, and it needs a second click to confirm the number
of recipients. A changed start time or venue proposes such a message by itself.

### 4.6 People connecting with each other

- Per event a switch "Guests can find each other" and a list of topics for that event.
- A guest who opts in (at registration or later in the portal) writes a small card once: first name
  and last initial, one line about themself, what they are looking for, topics, optionally a photo
  and one link (LinkedIn, website). The card is reused for the next event; the opt-in is per event.
- In the portal, "Who is coming" for that event: the cards of everyone who opted in, filter on
  topic, and up to three suggestions ("3 people share your interest in sleep"), ranked on shared
  topics.
- "Connect" sends a request with one short note. The other person gets an email with Accept and
  Decline. After Accept both see what the other chose to share (email, phone or link).
- At the event: every ticket has a second QR, "my card". Scanning someone's card with a phone sends
  the request; if both scanned each other it is accepted at once.
- After the event: "People I met" stays in the portal. The list of the event closes 30 days after.
- Staff see how many opted in and connected, can hide a card and can block a person from requests.
  The client record shows a person's connections and the event where each started.
- Privacy: nothing is shown without the person's own tick; withdrawing hides the card at once;
  health data, bookings and purchases are never part of a card; export and erasure cover the card
  and the connections.

Tables: `person_cards` and `person_connections` (crm), `bookings.networking_opted_in_at`,
`sessions.networking_enabled`, `sessions.networking_topics`.

## 5. Webinars (WebinarGeek)

### 5.1 Setting one up

Staff build the webinar in WebinarGeek as today (slides, polls, call-to-actions, replay). In BEAM
"New webinar" shows the broadcasts found in WebinarGeek; picking one fills in title, date and
length. Staff add price, artwork, materials and the page text. Without the token the link and the
broadcast number are typed in, as today. The setup check shows whether the webinar is free in
WebinarGeek, which required fields it asks, and whether WebinarGeek mails are still switched on.

### 5.2 Registration and joining

1. The person registers on the BEAM page (free: one step; paid: checkout). The seat is confirmed.
2. A job registers them in WebinarGeek with our registration id and stores the personal watch link.
3. BEAM mails the confirmation with the join link and calendar file, then the reminders
   (7 days, 3 days, 3 hours; the journey exists) and "we are live" if wanted.
4. The portal shows "My events & webinars": join button, materials, replay while it is available.
5. Cancelling in BEAM unsubscribes in WebinarGeek (the link stops working). WebinarGeek cannot
   change a registration: a new email address means unsubscribe and register again, with a new link.
   A cancelled or moved broadcast tells everyone.

### 5.3 Getting the results back

- A pull job per webinar: 15 minutes after the planned end, again after 1, 3 and 24 hours, then daily
  during the replay period, plus "Sync now" on the Results tab. One call for the list, one call per
  person for the details (300 calls a minute allowed), in batches.
- A webhook endpoint (`/api/webhooks/webinargeek`, signature checked) that only says "look again at
  this person": retries and most event names are not documented, so the pull stays the source.
- Per person per mode (live, replay): seconds watched, furthest point reached, first and last
  moment, plus poll answers, call-to-action clicks, questions and the rating, as far as the API
  gives them per viewer (section 9).
- Stored in the tables that exist: WebinarGeek returns each viewing session with its start and end
  position in the video, which become `watch_segments`; polls, clicks and questions become
  `webinar_interactions`. Every view, event, journey and report already builds on those two. A
  second sync adds only what is new.
- The same job writes the timeline events that already exist: `webinar.attended`, `webinar.watched`
  (15 min, 30 min, half, end), `webinar.no_show`, `webinar.poll_answered`, `webinar.cta_clicked`,
  `webinar.question_asked`, each once per person.
- People found in WebinarGeek who are not in BEAM are added as leads (decision 5).

### 5.4 What staff see

- Results tab: registered → joined live → watched 15 min → to the end → replay → clicked a
  call-to-action → booked or bought within 30 days; average and median watch time; a watch-time
  chart (how many people were still watching per 5 minutes); polls with answers; clicks per
  call-to-action; questions asked; where registrations came from (newsletter, automation, ad,
  site); and the list of people with their minutes, sortable, each opening the client pop-up.
- "Hot list": watched more than half or clicked a call-to-action, and has no booking yet. One click
  makes it an audience or a call list.
- Dashboard: the next event and webinar with fill rate; after a webinar its three key numbers.

### 5.5 Journeys that start working

The eleven webinar journeys in `seeds/webinar.ts` (registration, no-show with the replay, watched
15 and 30 minutes, to the end, poll answer, call-to-action click with a sales task, replay watched)
are reviewed, their mails checked in three languages, and switched on one by one from the
Automations screen. They fire from the synced results, so they run minutes to hours after the
broadcast, not during it.

### 5.6 Later in this phase

- Hybrid event: an event in the centre with an "online ticket" that registers in WebinarGeek.
- On-demand library: recorded webinars that can be watched any time after registering.

## 6. Everything connected

| Part of the app | What changes |
| --- | --- |
| Client record | Card "Events & webinars": each one with registered, came or not, minutes watched live and replay as a bar, polls, clicks, what followed (booking, purchase). Totals in the insight rings. Activity lines such as "Watched 42 of 60 minutes · Slaap en herstel". Connections made at events. |
| Audiences | Filters: registered for, attended, missed, watched at least N minutes or half, clicked a call-to-action, answered poll X with Y, events attended, event category, never joined a webinar. One-click groups: "Watched, not booked yet", "No-shows last 30 days", "Event guests this year". |
| Automations | Event and webinar triggers as above; new triggers `booking.transferred` and `connection.accepted`. |
| Newsletters | The "upcoming" block already lists events and webinars; add a "register in one click" button for known clients and a results line per event or webinar on the newsletter report ("14 registrations from this mail"). |
| Site and SEO | Event and webinar pages with structured data, a share image from the artwork, and an add-to-calendar feed. Old event addresses keep redirecting. |
| Portal | "My events & webinars": tickets with QR, join links, replays, materials, who is coming, my connections. |
| Money | Tickets as products at 21% VAT, invoice per paid order, credit note on refund, company invoice, member discount of 15% on events. |
| Dashboard and reports | Fill rate of what is coming; one report per event and per webinar; a season overview (registrations, attendance rate, revenue, conversion). |
| Claude connector | Prepare an event or webinar draft, read results as totals (never per person), prepare the follow-up newsletter and audience. Still no sending, no prices, no bookings. |
| AI | A short recap for staff after each webinar; the client's deep analysis includes events and watch behaviour. |
| Privacy | WebinarGeek added to the privacy register and the list of processors; watch-time profiling noted for the DPIA (the journeys already carry that mark); retention 2 years for watch data, 3 years for registrations, as set. |

## 7. Data changes (one set of migrations, both databases)

- `webinars`: `provider` (`native`, `webinargeek`), `provider_synced_at`, `provider_sync_error`,
  `replay_sync_days`; the two video checks apply to native rows only.
- `webinar_registrations`: `booking_id` (unique where set), `provider_subscription_id`; two more
  sources (`booking`, `provider`).
- `webinar_polls`, `webinar_ctas`: no change; their `key` is derived from the question or title,
  because WebinarGeek gives no ids.
- `sessions`: `registration_form_id`, `networking_enabled`, `networking_topics`, `series_key`.
  The WebinarGeek link and broadcast number stay where they are.
- `bookings`: `networking_opted_in_at`. The watch link stays where it is.
- New `person_cards`, `person_connections` (crm) with their privacy registration.
- Booking's rule "a session with a webinar is never bookable" narrows to native webinars.
- New event kinds: `booking.transferred`, `connection.requested`, `connection.accepted`.

## 8. Build order

Each phase ends with tests, a run on localhost with screenshots on computer and phone, and a deploy
to the demo. Phases 1 to 3 need nothing from WebinarGeek. Phases 4 and 5 are built and tested on
the fake and on sample results, and checked against the real API when the token is there.

| Phase | What | Done when |
| --- | --- | --- |
| 1. Foundations | The migrations of section 7; "Events & webinars" area with the tabs; one-step free registration; sample events and a sample webinar on the demo | an event and a webinar can be made, opened and registered for on the demo |
| 2. Events complete | Ticket types in use, registration questions, guest list, door mode with QR scan and walk-ins, message all guests, pass on a ticket, tell me about the next one, duplicate to dates, follow-up journeys on, report per event | a full event can be run on a phone at the door, from first ticket to follow-up mail |
| 3. Networking | Cards, opt-in, who is coming, requests by email, QR "my card", suggestions, staff controls, client record | two test guests find each other, connect, and see each other's shared contact |
| 4. Webinars: register and join | Broadcast picker, registration mirror, join link, mails, portal, cancel and move, settings screen with the connection's state | a registration appears in the (fake) WebinarGeek with our id and the join link works |
| 5. Webinars: results | Webhook, pull job, importer, events, journeys on, Results tab, hot list, client record card, audience filters, dashboard | sample results show per person on the record, in an audience and in the report |
| 6. With the real token | The checklist of section 9, field mapping fixed, one past broadcast pulled read-only, one test registration with our own address | real numbers of one BEAM webinar match WebinarGeek's own statistics page |
| 7. Extras | Hybrid online ticket, on-demand library, AI recap, connector tools, season overview | per item |

## 9. WebinarGeek API: known and to confirm

Read from docs.webinargeek.com and help.webinargeek.com on 2026-12-08.

| Topic | Documented |
| --- | --- |
| Access | `https://app.webinargeek.com/api/v2`, header `Api-Token`, one key per account. Premium and Enterprise (Premium 75 viewers: EUR 99 a month, EUR 59 a month when paid per year). 300 calls a minute, 25,000 a day. |
| Register | `POST /broadcasts/{id}/subscriptions`: `firstname` and `email` required, our `external_id`, `skip_confirmation_mail`, UTM. Returns the personal `watch_link`. |
| Cancel | `POST /subscriptions/{id}/unsubscribe`. There is no update and no delete. |
| Read | webinars, broadcasts (ended, cancelled, real duration, replay until), subscriptions (filter on broadcast and on "watched between"), questions, chat |
| Per person | watch time live and replay separately, each viewing session with positions (at most 100), poll answers, quiz answers, evaluation answers, call-to-action clicks with time and address, questions, chat, UTM |
| Webhooks | made by hand under Account > Integrations > Webhooks; HMAC-SHA256 signature; must answer HEAD; viewer data up to 2 hours after a live broadcast, 1 hour after a replay |
| Not there | creating webinars, polls or webhooks through the API; totals per poll; a percentage (we calculate it); who watched through the public replay link |

To check with the real key, before phase 5 counts as done:

1. Does the list of subscriptions leave out the polls, clicks and sessions (one call per person)?
2. How soon after a broadcast are watch times complete?
3. What comes back when the same email registers twice for one broadcast?
4. Does `skip_confirmation_mail` stop every automatic mail?
5. Can someone be registered after the end, to give replay access?
6. Which fields does an on-demand viewing fill, and can live and replay answers be told apart?
   Until then an answer counts as live for someone who watched live, else as replay.
7. Do `{{external_id}}` and `{{email}}` work inside a call-to-action address?
8. The exact webhook event names and the payload of "Webinar ended".

## 10. Questions for BEAM

1. Which WebinarGeek plan do you have? The API needs Premium or higher.
2. May BEAM send all webinar mails, with WebinarGeek's own mails off (decision 2)?
3. Networking as in decision 8: is that how you want guests to see each other?
4. The cancellation rule for paid event tickets (decision 10).
5. Do call-to-actions in your webinars point to BEAM pages (booking, package)? Then a purchase can
   be traced to the webinar.
6. How long do you keep a replay online?

## 11. As built (December 2026)

Where the build differs from the sections above:

- Registration questions live on the event itself (`sessions.registration_questions`, at most
  six, text or choice), not as a linked form. Answers are stored once per booking on the owner's
  seat (`bookings.registration_answers`) and shown under the guest's name and in the CSV.
- The networking tables (`person_cards`, `person_connections`) belong to the booking module.
  "My card" QR at the event and suggestions by topic are not built yet.
- Series: `sessions.series_id`. "Repeat on other dates" makes draft copies; ticket types and
  materials are not copied. "Tell me about the next one" is not built.
- Passing a ticket on: confirmed seats paid by order or free, at an event (not a webinar), before
  the start, without guests of their own. Credit-paid seats stay with their holder.
- There is no `replay_sync_days`: results are pulled for `PULL_DAYS` after the webinar.
- The join link goes by check-in code: `/join/<code>`.
- Seats registered in WebinarGeek write `webinar.registered`; WebinarGeek's AI summary is not stored.
- Without `WEBINARGEEK_API_TOKEN` there is no WebinarGeek client at all (no fake), so nothing is
  sent or fetched and "Fetch now" is hidden.
