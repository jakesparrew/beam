/**
 * Sample events and webinars for a demo database, next to `seed-demo.ts`:
 *
 *   pnpm --filter @beam/web exec tsx --tsconfig tsconfig.scripts.json --import ./scripts/stub-server-only.mjs scripts/sample-events.ts ../../.env.local
 *
 * The results of the past webinar go through the real importer, with the WebinarGeek fake filled
 * below. Seats for coming events are written without their booking facts, so no journey starts and
 * nobody gets a mail. Refuses a production or real database like the demo seed; a second run finds
 * its own events and adds nothing.
 */
import { bookings, jobs, personCards, personConnections, persons, sessions } from "@beam/db/schema";
import type { Db } from "@beam/db";
import { createWebinarGeekFake, type WebinarGeekViewer } from "@beam/integrations/webinargeek";
import { brusselsDate, newCheckinCode, zonedTimeToUtc } from "@beam/core/booking";
import { and, asc, createCtx, eq, isNull, sql, type Ctx, type Tx } from "@/lib/ctx";
import { upsertEventTicketProduct } from "@/modules/commerce/api";
import { importViewer, pullResults, setWebinarGeekClient } from "@/modules/webinar/server/webinargeek";
import { assertDemoAllowed, seededRandom } from "./seed-demo";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const PAST_BROADCAST = "900001";
const NEXT_BROADCAST = "900002";
const rand = seededRandom(20261208);
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
const at = (now: Date, days: number, time: string) => zonedTimeToUtc(brusselsDate(new Date(now.getTime() + days * DAY)), time);

type SessionInput = typeof sessions.$inferInsert;

/** The sample session, or null when an earlier run made it. */
async function addSession(tx: Tx, now: Date, input: Omit<SessionInput, "kind" | "creditCost" | "status">): Promise<typeof sessions.$inferSelect | null> {
  const [known] = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.kind, "event"), sql`${sessions.title}->>'nl-BE' = ${(input.title as Record<string, string>)["nl-BE"]!}`))
    .limit(1);
  if (known) return null;
  const [row] = await tx
    .insert(sessions)
    .values({ kind: "event", creditCost: 0, status: "open", publishedAt: new Date(Math.min(now.getTime(), input.startsAt.getTime()) - 14 * DAY), ...input })
    .returning();
  return row!;
}

async function addSeats(tx: Tx, sessionId: string, people: readonly { id: string }[], bookedAt: (i: number) => Date) {
  return tx
    .insert(bookings)
    .values(people.map((p, i) => ({ sessionId, personId: p.id, status: "confirmed" as const, paidWith: "free" as const, source: "site" as const, checkinCode: newCheckinCode(), createdAt: bookedAt(i) })))
    .returning();
}

const POLL_SLEEP = { question: "Hoe slaap je de laatste tijd?", answers: ["Goed", "Wisselend", "Slecht"] };
const POLL_WANT = { question: "Waar wil je als eerste aan werken?", answers: ["Meer energie", "Sneller herstellen", "Minder stress"] };
const ASKED = ["Hoeveel sessies zijn er nodig voor je verschil merkt?", "Kan ik dit combineren met krachttraining?", "Is dit geschikt als je slaapmedicatie neemt?", "Kan mijn partner meekomen?", "Worden de sessies terugbetaald?"];
const LIKED = ["Heel duidelijk uitgelegd", "Graag meer over voeding", "Mooie voorbeelden uit de praktijk", "Mocht iets langer duren"];
const NEW_VIEWERS = [
  ["Ellen", "Claessens"],
  ["Pieter", "Wouters"],
  ["Nathalie", "Simon"],
  ["Jonas", "De Backer"],
  ["Leen", "Hermans"],
] as const;

/** What one person did: some leave early, most stay long, a few watch the replay, some never come. */
function viewer(start: Date, durationSec: number): Partial<WebinarGeekViewer> {
  const r = rand();
  if (r < 0.2) return {};
  const replay = r < 0.33;
  const leavesEarly = rand() < 0.3;
  const from = replay ? 0 : Math.floor(rand() * 5) * 60;
  const to = Math.max(from + 120, Math.floor(durationSec * (leavesEarly ? 0.1 + rand() * 0.3 : 0.65 + rand() * 0.35)));
  const startAt = replay ? new Date(start.getTime() + (1 + rand() * 2) * DAY) : new Date(start.getTime() + from * 1000);
  const view = { startAt, endAt: new Date(startAt.getTime() + (to - from) * 1000), fromSec: from, toSec: to };
  const during = (share: number) => new Date(startAt.getTime() + (to - from) * share * 1000);
  const stayed = to > durationSec * 0.6;
  return {
    ...(replay ? { watchedReplay: true, replayStartAt: startAt, replaySec: to - from, replaySessions: [view] } : { watchedLive: true, watchStartAt: startAt, watchSec: to - from, sessions: [view] }),
    polls: replay ? [] : [{ question: POLL_SLEEP.question, answers: [pick(POLL_SLEEP.answers)] }, ...(stayed ? [{ question: POLL_WANT.question, answers: [pick(POLL_WANT.answers)] }] : [])],
    ctas: stayed && rand() < 0.45 ? [{ title: "Boek je kennismaking", url: "https://beam.be/nl/boeken", at: during(0.95) }] : [],
    questions: stayed && ASKED.length && rand() < 0.35 ? [{ text: ASKED.shift()!, at: during(0.8) }] : [],
    evaluation: stayed && LIKED.length && rand() < 0.4 ? [{ question: "Wat vond je van dit webinar?", answers: [LIKED.shift()!] }] : [],
  };
}

async function webinars(ctx: Ctx, people: readonly { id: string; email: string | null }[]): Promise<string[]> {
  const { tx, now } = ctx;
  const made: string[] = [];
  const start = at(now, -5, "20:00");
  const past = await addSession(tx, now, {
    title: { "nl-BE": "Slaap, stress en herstel", "fr-BE": "Sommeil, stress et récupération", en: "Sleep, stress and recovery" },
    description: {
      "nl-BE": "In drie kwartier leer je wat slaaptekort met je lichaam doet en welke stappen het snelst helpen.",
      "fr-BE": "En trois quarts d'heure, découvrez ce que le manque de sommeil fait à votre corps et les étapes qui aident le plus vite.",
      en: "In 45 minutes you learn what a lack of sleep does to your body and which steps help fastest.",
    },
    eventCategory: "webinar",
    startsAt: start,
    endsAt: new Date(start.getTime() + 45 * MIN),
    capacitySeats: 200,
    webinarGeekUrl: "https://beam.webinargeek.com/slaap-stress-en-herstel",
    webinarGeekBroadcastId: PAST_BROADCAST,
  });
  if (past) {
    const seats = await addSeats(tx, past.id, people.slice(0, 28), (i) => new Date(start.getTime() - (1 + (i % 12)) * DAY));
    const durationSec = 47 * 60;
    const fake = createWebinarGeekFake();
    fake.setBroadcast({ id: PAST_BROADCAST, title: "Slaap, stress en herstel", startsAt: start, startedAt: start, endedAt: new Date(start.getTime() + durationSec * 1000), hasEnded: true, durationSec, replayAvailable: true, replayUntilAt: new Date(start.getTime() + 30 * DAY) });
    for (const s of seats) fake.setViewer(PAST_BROADCAST, { email: people.find((p) => p.id === s.personId)!.email!, externalId: s.id, createdAt: s.createdAt, ...viewer(start, durationSec) });
    for (const [firstName, lastName] of NEW_VIEWERS) {
      fake.setViewer(PAST_BROADCAST, { email: `${firstName}.${lastName}@example.com`.toLowerCase().replace(/\s/g, ""), firstName, lastName, createdAt: new Date(start.getTime() - 3 * DAY), utm: { source: "instagram", medium: "social" }, ...viewer(start, durationSec) });
    }
    setWebinarGeekClient(fake);
    try {
      await pullResults(ctx, past.id);
      // The pull queues one import per viewer; they run here, while the fake is in place.
      const mine = and(eq(jobs.kind, "webinar.import_viewer"), eq(jobs.status, "pending"));
      for (const j of await tx.select().from(jobs).where(mine)) await importViewer(ctx, j.payload as { registrationId: string; subscriptionId: string });
      await tx.delete(jobs).where(mine);
    } finally {
      setWebinarGeekClient(undefined);
    }
    made.push(past.id);
  }

  const soon = at(now, 9, "20:00");
  const next = await addSession(tx, now, {
    title: { "nl-BE": "Meer energie in de winter", "fr-BE": "Plus d'énergie en hiver", en: "More energy in winter" },
    description: {
      "nl-BE": "Praktische gewoontes voor licht, slaap en beweging in de donkere maanden, met tijd voor je vragen.",
      "fr-BE": "Des habitudes pratiques pour la lumière, le sommeil et le mouvement pendant les mois sombres, avec du temps pour vos questions.",
      en: "Practical habits for light, sleep and movement in the dark months, with time for your questions.",
    },
    eventCategory: "webinar",
    startsAt: soon,
    endsAt: new Date(soon.getTime() + 60 * MIN),
    capacitySeats: 200,
    webinarGeekUrl: "https://beam.webinargeek.com/meer-energie-in-de-winter",
    webinarGeekBroadcastId: NEXT_BROADCAST,
  });
  if (next) {
    await addSeats(tx, next.id, people.slice(12, 29), (i) => new Date(now.getTime() - (i % 6) * DAY));
    made.push(next.id);
  }
  return made;
}

const CARDS = [
  { headline: "Zaakvoerder van een klein bureau, altijd moe in de winter", lookingFor: "Hoe anderen werk en herstel combineren", topics: ["ondernemen", "slaap"] },
  { headline: "Loopt marathons, zoekt sneller herstel", lookingFor: "Ervaringen met koude na het lopen", topics: ["sport"] },
  { headline: "Mama van twee, net terug aan het werk", lookingFor: "Kleine gewoontes die echt helpen", topics: ["slaap", "voeding"] },
  { headline: "Kinesitherapeut", lookingFor: "Collega's die met ademwerk werken", topics: ["sport", "ondernemen"] },
  { headline: "Kookt graag gezond, wil meer energie", lookingFor: "Recepten en wat werkt voor anderen", topics: ["voeding"] },
  { headline: "Gepensioneerd, wandelt elke dag", lookingFor: "Mensen om samen te wandelen", topics: ["sport", "slaap"] },
];

/**
 * A past lecture with check-ins and answers, and a coming paid workshop with questions,
 * networking (cards, one connection, one open request) and a second date in the same series.
 */
async function events(ctx: Ctx, people: readonly { id: string }[]): Promise<string[]> {
  const tx = ctx.tx;
  const now = ctx.now;
  const made: string[] = [];

  const lectureStart = at(now, -3, "19:30");
  const lecture = await addSession(tx, now, {
    title: { "nl-BE": "Lezing: ademwerk voor beginners", "fr-BE": "Conférence : la respiration pour débutants", en: "Talk: breathwork for beginners" },
    description: {
      "nl-BE": "Wat ademwerk met je zenuwstelsel doet, en drie oefeningen om thuis mee te beginnen.",
      "fr-BE": "Ce que la respiration fait à votre système nerveux, et trois exercices pour commencer chez vous.",
      en: "What breathwork does to your nervous system, and three exercises to start at home.",
    },
    eventCategory: "lecture",
    startsAt: lectureStart,
    endsAt: new Date(lectureStart.getTime() + 90 * MIN),
    capacitySeats: 24,
    location: "BEAM, zaal 1",
    registrationQuestions: [{ key: "ervaring", label: { "nl-BE": "Heb je al ervaring met ademwerk?" }, kind: "choice", options: ["Nee", "Een beetje", "Ja"], required: true }],
  });
  if (lecture) {
    const seats = await addSeats(tx, lecture.id, people.slice(30, 48), (i) => new Date(lectureStart.getTime() - (10 - (i % 9)) * DAY));
    for (const [i, s] of seats.entries()) {
      const came = i % 6 !== 5;
      await tx
        .update(bookings)
        .set({
          status: came ? "attended" : "no_show",
          ...(came ? { attendedAt: new Date(lectureStart.getTime() - (15 - (i % 12)) * MIN) } : { noShowMarkedAt: new Date(lectureStart.getTime() + 2 * 60 * MIN) }),
          registrationAnswers: { ervaring: pick(["Nee", "Nee", "Een beetje", "Ja"]) },
        })
        .where(eq(bookings.id, s.id));
    }
    made.push(lecture.id);
  }

  const workshopStart = at(now, 16, "10:00");
  const title = { "nl-BE": "Workshop koude en warmte", "fr-BE": "Atelier froid et chaleur", en: "Cold and heat workshop" };
  const workshop = await addSession(tx, now, {
    title,
    description: {
      "nl-BE": "Een ochtend sauna, koud bad en ademwerk in kleine groep, met lunch. Je leert hoe je het thuis veilig opbouwt.",
      "fr-BE": "Une matinée sauna, bain froid et respiration en petit groupe, avec lunch. Vous apprenez à le pratiquer chez vous en sécurité.",
      en: "A morning of sauna, cold bath and breathwork in a small group, with lunch. You learn how to build it up safely at home.",
    },
    eventCategory: "experience",
    startsAt: workshopStart,
    endsAt: new Date(workshopStart.getTime() + 180 * MIN),
    capacitySeats: 20,
    location: "BEAM",
    networkingEnabled: true,
    networkingTopics: ["ondernemen", "sport", "voeding", "slaap"],
    registrationQuestions: [
      { key: "doel", label: { "nl-BE": "Wat wil je eruit halen?" }, kind: "text", options: [], required: true },
      { key: "lunch", label: { "nl-BE": "Wensen voor de lunch" }, kind: "choice", options: ["Geen", "Vegetarisch", "Veganistisch", "Glutenvrij"], required: false },
    ],
  });
  if (workshop) {
    const { productId } = await upsertEventTicketProduct(tx, ctx, { sku: `EVT-${workshop.id.replace(/-/g, "").slice(0, 28).toUpperCase()}`, name: title, amountCents: 4500 });
    await tx.update(sessions).set({ productId, seriesId: workshop.id }).where(eq(sessions.id, workshop.id));
    const guests = people.slice(48, 60);
    const seats = await addSeats(tx, workshop.id, guests, (i) => new Date(now.getTime() - (i % 8) * DAY));
    const goals = ["Beter leren omgaan met koude", "Rustiger slapen", "Iets nieuws proberen", "Sneller herstellen na het sporten"];
    for (const [i, s] of seats.entries()) {
      await tx
        .update(bookings)
        .set({ registrationAnswers: { doel: pick(goals), lunch: pick(["Geen", "Geen", "Vegetarisch", "Glutenvrij"]) }, ...(i < CARDS.length ? { networkingOptedInAt: new Date(now.getTime() - i * DAY) } : {}) })
        .where(eq(bookings.id, s.id));
    }
    for (const [i, card] of CARDS.entries()) if (guests[i]) await tx.insert(personCards).values({ personId: guests[i].id, ...card }).onConflictDoNothing();
    if (guests[2]) {
      await tx.insert(personConnections).values({ requesterPersonId: guests[0]!.id, recipientPersonId: guests[2].id, sessionId: workshop.id, status: "accepted", respondedAt: new Date(now.getTime() - DAY) }).onConflictDoNothing();
      await tx.insert(personConnections).values({ requesterPersonId: guests[1]!.id, recipientPersonId: guests[0]!.id, sessionId: workshop.id }).onConflictDoNothing();
    }
    const secondStart = at(now, 44, "10:00");
    const [second] = await tx
      .insert(sessions)
      .values({ ...workshop, id: undefined, createdAt: undefined, updatedAt: undefined, productId, seriesId: workshop.id, startsAt: secondStart, endsAt: new Date(secondStart.getTime() + 180 * MIN) })
      .returning({ id: sessions.id });
    made.push(workshop.id, second!.id);
  }
  return made;
}

export async function addSampleEvents(db: Db, now = new Date()): Promise<string[]> {
  await assertDemoAllowed(db);
  return db.transaction(async (tx) => {
    const ctx = createCtx({ tx, actor: { kind: "system", jobId: "sample-events" }, requestId: "sample-events", now });
    const people = await tx.select({ id: persons.id, email: persons.email }).from(persons).where(and(sql`${persons.email} like '%@example.com'`, isNull(persons.mergedIntoPersonId))).orderBy(asc(persons.email)).limit(60);
    return [...(await webinars(ctx, people)), ...(await events(ctx, people))];
  });
}

const file = process.argv[2];
if (file && /sample-events\.ts$/.test(process.argv[1] ?? "")) {
  void (async () => {
    (await import("dotenv")).config({ path: file, quiet: true });
    const handle = await (await import("@beam/db")).getDbHandle();
    const made = await addSampleEvents(handle.db).finally(() => handle.close());
    console.log(made.length ? `${made.length} sample events added:\n${made.join("\n")}` : "nothing to add");
  })().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
