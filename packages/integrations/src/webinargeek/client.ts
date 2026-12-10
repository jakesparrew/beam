/**
 * WebinarGeek API v2 (BEAM hosts its webinars on WebinarGeek; docs/plan/07-events-webinars.md
 * section 9, read from docs.webinargeek.com on 2026-12-08). Header `Api-Token`; 300 calls a minute,
 * 25,000 a day; Premium plans and up. What BEAM uses:
 *
 * - register and cancel: `POST /broadcasts/{id}/subscriptions` (`firstname` and `email` required,
 *   `skip_confirmation_mail` because BEAM sends the mails) and `POST /subscriptions/{id}/unsubscribe`.
 * - choose a broadcast: `GET /webinars` (episodes with their broadcasts), `GET /webinars/{id}` and
 *   `GET /webinars/{id}/emails` for the setup check, `GET /broadcasts/{id}` for what really happened.
 * - results: `GET /subscriptions?broadcast_id=` for everyone, `GET /subscriptions/{id}` per viewer
 *   (viewing sessions with positions, poll answers, calls to action, questions).
 *
 * 401/403 and other 4xx are permanent; 408, 425, 429 and 5xx retry. Times are Unix seconds. Every
 * answer is parsed tolerantly: a missing or odd optional field becomes null or an empty list, so a
 * new field or a plan without polls never breaks a sync. WebinarGeek's webhooks sign the raw body
 * as `Signature: sha256=<hex>`: check them with `verifyWebhookSignature` of `../webhook`.
 */
import { z } from "zod";
import { digestRequest } from "../_shared/digest";
import { errorFromStatus } from "../_shared/errors";
import { trackCall, withTimeout } from "../_shared/timeout";
import { noopOnCall, type FetchLike, type OnCall } from "../_shared/types";

export const WEBINARGEEK_BASE_URL = "https://app.webinargeek.com/api/v2";
/** The API's own maximum page size. */
export const WEBINARGEEK_PAGE_SIZE = 1000;

export type WebinarGeekSubscriber = {
  email: string;
  firstName: string;
  lastName?: string | null;
  /** Our booking id, so a subscription can be traced back. */
  externalId?: string;
  utm?: { source?: string; medium?: string; campaign?: string; content?: string; term?: string };
};

export type WebinarGeekSubscription = { id: string; watchUrl: string | null };

/** One date of one webinar, as the picker shows it. */
export type WebinarGeekBroadcast = {
  id: string;
  webinarId: string | null;
  title: string;
  url: string | null;
  startsAt: Date | null;
  /** Planned length; the real one (`durationSec`) exists once it ended. */
  estimatedSec: number | null;
  hasEnded: boolean;
  cancelled: boolean;
  startedAt: Date | null;
  endedAt: Date | null;
  durationSec: number | null;
  replayAvailable: boolean;
  replayUntilAt: Date | null;
  /** WebinarGeek's own AI summary, when it made one (any language). */
  summary: string | null;
};

/** What can go wrong with the set-up of a webinar, read before selling seats. */
export type WebinarGeekSetup = {
  /** Required registration fields BEAM does not send (it sends first name, last name and email). */
  requiredFields: string[];
  /** WebinarGeek mails that are still switched on, by name. */
  activeMails: string[];
};

export type WebinarGeekViewingSession = { startAt: Date; endAt: Date | null; fromSec: number; toSec: number };

/** One person registered in WebinarGeek. The lists are filled by `getSubscription` only. */
export type WebinarGeekViewer = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  externalId: string | null;
  unsubscribed: boolean;
  createdAt: Date | null;
  watchedLive: boolean;
  watchedReplay: boolean;
  watchStartAt: Date | null;
  watchSec: number;
  replayStartAt: Date | null;
  replaySec: number;
  utm: { source?: string; medium?: string; campaign?: string; content?: string; term?: string };
  sessions: WebinarGeekViewingSession[];
  replaySessions: WebinarGeekViewingSession[];
  polls: Array<{ question: string; answers: string[] }>;
  evaluation: Array<{ question: string; answers: string[] }>;
  ctas: Array<{ title: string; url: string | null; at: Date | null }>;
  questions: Array<{ text: string; at: Date | null }>;
};

export interface WebinarGeekClient {
  /** The account's name: a cheap call that proves the token works. */
  account(): Promise<{ name: string | null }>;
  subscribe(broadcastId: string, subscriber: WebinarGeekSubscriber): Promise<WebinarGeekSubscription>;
  unsubscribe(subscriptionId: string): Promise<void>;
  /** Every broadcast of every webinar, the past ones too, newest first. */
  listBroadcasts(): Promise<WebinarGeekBroadcast[]>;
  getBroadcast(broadcastId: string): Promise<WebinarGeekBroadcast>;
  getSetup(webinarId: string): Promise<WebinarGeekSetup>;
  listSubscriptions(broadcastId: string, page: number): Promise<{ viewers: WebinarGeekViewer[]; hasMore: boolean }>;
  getSubscription(subscriptionId: string): Promise<WebinarGeekViewer>;
}

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

const idText = z.union([z.number(), z.string()]).transform(String);
const str = z.string().nullish().catch(null).transform((v) => v?.trim() || null);
const num = z.coerce.number().nullish().catch(null).transform((v) => (v !== null && v !== undefined && Number.isFinite(v) && v > 0 ? Math.round(v) : 0));
const flag = z.boolean().nullish().catch(false).transform((v) => v === true);
const unix = z.number().nullish().catch(null).transform((v) => (v ? new Date(v * 1000) : null));
const httpsUrl = str.transform((v) => (v?.startsWith("https://") ? v : null));
/** A list whose unreadable entries are dropped. */
const list = <T extends z.ZodType>(item: T) =>
  z
    .array(z.unknown())
    .nullish()
    .catch([])
    .transform((rows) => (rows ?? []).flatMap((r) => { const p = item.safeParse(r); return p.success ? [p.data as z.output<T>] : []; }));

const SessionSchema = z
  .object({ start_at: z.number(), end_at: z.number().nullish(), start_position: z.coerce.number(), end_position: z.coerce.number().nullish(), duration: z.coerce.number().nullish() })
  .transform((s) => {
    const fromSec = Math.max(0, Math.floor(s.start_position));
    return {
      startAt: new Date(s.start_at * 1000),
      endAt: s.end_at ? new Date(s.end_at * 1000) : null,
      fromSec,
      toSec: Math.max(fromSec, Math.floor(s.end_position ?? fromSec + (s.duration ?? 0))),
    };
  });
const AnswersSchema = z.object({ question: z.string().min(1), answers: z.array(z.coerce.string()).catch([]) });

const ViewerSchema = z
  .object({
    id: idText,
    email: z.string().min(3),
    firstname: str,
    surname: str,
    phone: str,
    external_id: z.union([z.string(), z.number()]).nullish().catch(null),
    unsubscribed: flag,
    created_at: unix,
    watched_live: flag,
    watched_replay: flag,
    watch_start: unix,
    watch_duration: num,
    watch_start_replay: unix,
    watch_duration_replay: num,
    utm_source: str,
    utm_medium: str,
    utm_campaign: str,
    utm_content: str,
    utm_term: str,
    viewing_sessions: list(SessionSchema),
    replay_viewing_sessions: list(SessionSchema),
    poll_votes: list(AnswersSchema),
    evaluation_form_answers: list(AnswersSchema),
    calls_to_action: list(z.object({ title: z.string().min(1), url: httpsUrl, created_at: unix })),
    questions: list(z.object({ question: z.string().min(1), created_at: unix })),
  })
  .transform((v): WebinarGeekViewer => {
    const utm = { source: v.utm_source, medium: v.utm_medium, campaign: v.utm_campaign, content: v.utm_content, term: v.utm_term };
    return {
      id: v.id,
      email: v.email.trim(),
      firstName: v.firstname,
      lastName: v.surname,
      phone: v.phone,
      externalId: v.external_id === null || v.external_id === undefined || v.external_id === "" ? null : String(v.external_id),
      unsubscribed: v.unsubscribed,
      createdAt: v.created_at,
      watchedLive: v.watched_live,
      watchedReplay: v.watched_replay,
      watchStartAt: v.watch_start,
      watchSec: v.watch_duration,
      replayStartAt: v.watch_start_replay,
      replaySec: v.watch_duration_replay,
      utm: Object.fromEntries(Object.entries(utm).filter(([, value]) => value)) as WebinarGeekViewer["utm"],
      sessions: v.viewing_sessions,
      replaySessions: v.replay_viewing_sessions,
      polls: v.poll_votes,
      evaluation: v.evaluation_form_answers,
      ctas: v.calls_to_action.map((c) => ({ title: c.title, url: c.url, at: c.created_at })),
      questions: v.questions.map((q) => ({ text: q.question, at: q.created_at })),
    };
  });

const summaryText = z
  .object({ summaries: z.object({ short: z.record(z.string(), z.string()) }) })
  .nullish()
  .catch(null)
  .transform((e) => Object.values(e?.summaries.short ?? {}).find((s) => s.trim()) ?? null);

const BroadcastSchema = z.object({
  id: idText,
  date: unix,
  has_ended: flag,
  cancelled: flag,
  started_at: unix,
  ended_at: unix,
  duration: num,
  replay_available: flag,
  replay_available_until: unix,
  enrichments: summaryText,
});
const EpisodeSchema = z.object({ title: str, estimated_duration: num, broadcasts: list(BroadcastSchema) });
const WebinarSchema = z.object({
  id: idText,
  title: str,
  url: httpsUrl,
  episodes: list(EpisodeSchema),
  registration_fields: list(z.object({ name: z.string(), label: str, mandatory: flag })),
});
const BroadcastDetailSchema = BroadcastSchema.extend({
  episode: EpisodeSchema.partial().nullish().catch(null),
  webinar: z.object({ id: idText, title: str, url: httpsUrl }).nullish().catch(null),
});

const broadcastOf = (
  b: z.output<typeof BroadcastSchema>,
  of: { webinarId: string | null; title: string | null; url: string | null; estimatedSec: number | undefined },
): WebinarGeekBroadcast => ({
  id: b.id,
  webinarId: of.webinarId,
  title: of.title ?? "Webinar",
  url: of.url,
  startsAt: b.date,
  estimatedSec: of.estimatedSec || null,
  hasEnded: b.has_ended,
  cancelled: b.cancelled,
  startedAt: b.started_at,
  endedAt: b.ended_at,
  durationSec: b.duration || null,
  replayAvailable: b.replay_available,
  replayUntilAt: b.replay_available_until,
  summary: b.enrichments,
});

/** The fields BEAM sends when it registers someone. */
const SENT_FIELDS = new Set(["firstname", "surname", "email"]);

// ---------------------------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------------------------

export type WebinarGeekClientOptions = { apiToken: string; baseUrl?: string; onCall?: OnCall; fetch?: FetchLike; timeoutMs?: number };

export function createWebinarGeekClient(options: WebinarGeekClientOptions): WebinarGeekClient {
  const onCall = options.onCall ?? noopOnCall;
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const base = (options.baseUrl ?? WEBINARGEEK_BASE_URL).replace(/\/$/, "");

  function call<T>(operation: string, method: "GET" | "POST", path: string, parse: (body: unknown) => T, payload?: unknown): Promise<T> {
    return trackCall(onCall, { provider: "webinargeek", operation, requestDigest: digestRequest({ method, path }) }, () =>
      withTimeout(
        async (signal) => {
          const res = await doFetch(`${base}${path}`, {
            method,
            headers: { accept: "application/json", "api-token": options.apiToken, ...(payload === undefined ? {} : { "content-type": "application/json" }) },
            ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
            signal,
          });
          if (!res.ok) throw errorFromStatus("webinargeek", operation, res.status, await res.text().catch(() => ""));
          return { value: parse(await res.json().catch(() => null)), statusCode: res.status };
        },
        options.timeoutMs ?? 15_000,
        { provider: "webinargeek", operation },
      ),
    );
  }

  const getWebinar = (id: string) => call("webinars.get", "GET", `/webinars/${encodeURIComponent(id)}?include_past=true`, (b) => WebinarSchema.parse(b));

  return {
    account: () =>
      call("account.get", "GET", "/account", (b) => ({ name: z.object({ company_name: str, name: str }).partial().transform((a) => a.company_name ?? a.name ?? null).catch(null).parse(b) })),

    subscribe: (broadcastId, s) =>
      call(
        "subscriptions.create",
        "POST",
        `/broadcasts/${encodeURIComponent(broadcastId)}/subscriptions`,
        (b) => z.object({ id: idText, watch_link: httpsUrl }).transform((r) => ({ id: r.id, watchUrl: r.watch_link })).parse(b),
        {
          firstname: s.firstName,
          ...(s.lastName ? { surname: s.lastName } : {}),
          email: s.email,
          ...(s.externalId ? { external_id: s.externalId } : {}),
          skip_confirmation_mail: true,
          ...(s.utm && Object.keys(s.utm).length ? { subscription_utm_tag_attributes: Object.fromEntries(Object.entries(s.utm).map(([k, v]) => [`utm_${k}`, v])) } : {}),
        },
      ),

    unsubscribe: (id) => call("subscriptions.unsubscribe", "POST", `/subscriptions/${encodeURIComponent(id)}/unsubscribe`, () => undefined, {}),

    async listBroadcasts() {
      const out: WebinarGeekBroadcast[] = [];
      for (let page = 1; page <= 20; page++) {
        const body = await call("webinars.list", "GET", `/webinars?include_past=true&per_page=100&page=${page}`, (b) =>
          z.object({ webinars: list(WebinarSchema), pages: z.object({ next: z.unknown() }).nullish().catch(null) }).parse(b),
        );
        for (const w of body.webinars) {
          for (const e of w.episodes) for (const b of e.broadcasts) out.push(broadcastOf(b, { webinarId: w.id, title: e.title ?? w.title, url: w.url, estimatedSec: e.estimated_duration }));
        }
        if (!body.pages?.next) break;
      }
      return out.sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0));
    },

    getBroadcast: (id) =>
      call("broadcasts.get", "GET", `/broadcasts/${encodeURIComponent(id)}`, (b) => {
        const d = BroadcastDetailSchema.parse(b);
        return broadcastOf(d, { webinarId: d.webinar?.id ?? null, title: d.episode?.title ?? d.webinar?.title ?? null, url: d.webinar?.url ?? null, estimatedSec: d.episode?.estimated_duration });
      }),

    async getSetup(webinarId) {
      const [webinar, mails] = await Promise.all([
        getWebinar(webinarId),
        call("webinars.emails", "GET", `/webinars/${encodeURIComponent(webinarId)}/emails?per_page=100`, (b) => z.object({ emails: list(z.object({ name: str, subject: str, active: flag })) }).parse(b)),
      ]);
      return {
        requiredFields: webinar.registration_fields.filter((f) => f.mandatory && !SENT_FIELDS.has(f.name)).map((f) => f.label ?? f.name),
        activeMails: mails.emails.filter((m) => m.active).map((m) => m.name ?? m.subject ?? "?"),
      };
    },

    listSubscriptions: (broadcastId, page) =>
      call("subscriptions.list", "GET", `/subscriptions?broadcast_id=${encodeURIComponent(broadcastId)}&per_page=${WEBINARGEEK_PAGE_SIZE}&page=${page}`, (b) => {
        const body = z.object({ subscriptions: list(ViewerSchema), pages: z.object({ next: z.unknown() }).nullish().catch(null) }).parse(b);
        return { viewers: body.subscriptions, hasMore: !!body.pages?.next };
      }),

    getSubscription: (id) => call("subscriptions.get", "GET", `/subscriptions/${encodeURIComponent(id)}`, (b) => ViewerSchema.parse(b)),
  };
}
