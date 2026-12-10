import { describe, expect, it } from "vitest";
import { IntegrationError, type IntegrationCallEntry } from "../_shared";
import { createWebinarGeekClient } from "./client";
import { createWebinarGeekFake } from "./fake";

describe("createWebinarGeekClient (injected fetch, no network)", () => {
  it("posts the subscriber to the broadcast with the Api-Token header and returns the watch link", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const entries: IntegrationCallEntry[] = [];
    const client = createWebinarGeekClient({
      apiToken: "tok",
      onCall: (e) => void entries.push(e),
      fetch: (url, init) => {
        seen.push({ url: String(url), init: init! });
        return Promise.resolve(new Response(JSON.stringify({ id: 991, watch_link: "https://beam.webinargeek.com/watch/abc" }), { status: 201 }));
      },
    });
    const sub = await client.subscribe("123", { email: "an@example.com", firstName: "An", lastName: "Peeters", externalId: "bk-1" });
    expect(sub).toEqual({ id: "991", watchUrl: "https://beam.webinargeek.com/watch/abc" });
    expect(seen[0]!.url).toBe("https://app.webinargeek.com/api/v2/broadcasts/123/subscriptions");
    expect(seen[0]!.init.method).toBe("POST");
    expect((seen[0]!.init.headers as Record<string, string>)["api-token"]).toBe("tok");
    expect(JSON.parse(seen[0]!.init.body as string)).toEqual({ firstname: "An", surname: "Peeters", email: "an@example.com", external_id: "bk-1", skip_confirmation_mail: true });
    expect(entries).toMatchObject([{ provider: "webinargeek", operation: "subscriptions.create", ok: true, statusCode: 201 }]);
  });

  it("treats 401/403 as permanent and 5xx as retryable", async () => {
    const withStatus = (status: number) => createWebinarGeekClient({ apiToken: "x", fetch: () => Promise.resolve(new Response("nope", { status })) });
    await expect(withStatus(403).subscribe("1", { email: "a@b.be", firstName: "A" })).rejects.toMatchObject({ retryable: false, statusCode: 403 });
    await expect(withStatus(503).subscribe("1", { email: "a@b.be", firstName: "A" })).rejects.toMatchObject({ retryable: true, statusCode: 503 });
  });
});

describe("reading results (the documented example answers)", () => {
  const client = (body: unknown) => {
    const urls: string[] = [];
    return { urls, api: createWebinarGeekClient({ apiToken: "x", fetch: (url) => (urls.push(String(url)), Promise.resolve(new Response(JSON.stringify(body)))) }) };
  };
  const viewer = {
    id: 1, firstname: "John", surname: "Smith", email: "john@smith.com", external_id: "my_internal_id", utm_source: "facebook", utm_medium: null,
    watched_live: true, watched_replay: true, watch_start: 1546250583, watch_duration: 3000, watch_start_replay: 1546336983, watch_duration_replay: 1200, unsubscribed: false, created_at: 1546250583,
    poll_votes: [{ question: "Have you ever worked with us before?", answers: ["Yes"] }],
    calls_to_action: [{ title: "Visit my webpage", type: "url", url: "https://www.webinargeek.com", created_at: 1546250693 }, { title: "Click a button", type: "store", created_at: 1546250693 }],
    questions: [{ id: 1, question: "First question", upvotes_count: 1, created_at: 1609498800 }],
    viewing_sessions: [{ start_at: 1546250583, end_at: 1546252383, start_position: 0, end_position: 1800, duration: 1800 }, { start_at: 1546252983, end_at: null, start_position: 2400, end_position: null, duration: 60 }, { broken: true }],
    replay_viewing_sessions: [{ start_at: 1546336983, end_at: 1546337583, start_position: 0, end_position: 600, duration: 600 }],
  };

  it("reads one viewer with sessions, polls, clicks and questions", async () => {
    const v = await client(viewer).api.getSubscription("1");
    expect(v).toMatchObject({ id: "1", email: "john@smith.com", externalId: "my_internal_id", watchedLive: true, watchSec: 3000, replaySec: 1200, utm: { source: "facebook" } });
    expect(v.sessions.map((s) => [s.fromSec, s.toSec, s.endAt === null])).toEqual([[0, 1800, false], [2400, 2460, true]]);
    expect(v.polls).toEqual([{ question: "Have you ever worked with us before?", answers: ["Yes"] }]);
    expect(v.ctas.map((c) => c.url)).toEqual(["https://www.webinargeek.com", null]);
    expect(v.questions[0]).toEqual({ text: "First question", at: new Date(1609498800_000) });
  });

  it("lists subscriptions of a broadcast and survives an answer without the detail fields", async () => {
    const c = client({ total_count: 1, subscriptions: [{ id: 2, email: "a@b.be" }, { id: 3 }], pages: { next: null } });
    const page = await c.api.listSubscriptions("77", 1);
    expect(c.urls[0]).toContain("/subscriptions?broadcast_id=77&per_page=1000&page=1");
    expect(page).toMatchObject({ hasMore: false, viewers: [{ id: "2", email: "a@b.be", watchSec: 0, sessions: [], polls: [] }] });
    expect(page.viewers).toHaveLength(1);
  });

  it("reads a broadcast and the choices of the picker", async () => {
    const broadcast = { id: 5, date: 1546250583, has_ended: true, cancelled: false, started_at: 1546250583, ended_at: 1546254183, duration: 3600, replay_available: true, replay_available_until: 1754031680, enrichments: { summaries: { short: { en: "A concise overview." } } } };
    const one = await client({ ...broadcast, episode: { title: "Sleep", estimated_duration: 3600 }, webinar: { id: 9, title: "W", url: "https://x.webinargeek.com/w" } }).api.getBroadcast("5");
    expect(one).toMatchObject({ id: "5", webinarId: "9", title: "Sleep", hasEnded: true, durationSec: 3600, replayAvailable: true, summary: "A concise overview." });
    const all = await client({ webinars: [{ id: 9, title: "W", url: "https://x.webinargeek.com/w", episodes: [{ title: null, estimated_duration: 1800, broadcasts: [{ ...broadcast, enrichments: {} }] }] }], pages: { next: null } }).api.listBroadcasts();
    expect(all).toMatchObject([{ id: "5", title: "W", estimatedSec: 1800, summary: null }]);
  });
});

describe("createWebinarGeekFake", () => {
  it("keeps one subscription per email per broadcast and can fail", async () => {
    const fake = createWebinarGeekFake();
    const a = await fake.subscribe("7", { email: "An@example.com", firstName: "An" });
    const b = await fake.subscribe("7", { email: "an@example.com", firstName: "An" });
    expect(b).toEqual(a);
    expect(a.watchUrl).toMatch(/^https:\/\//);
    expect(fake.subscriptions).toHaveLength(1);
    fake.failNext(500);
    await expect(fake.subscribe("7", { email: "x@y.be", firstName: "X" })).rejects.toBeInstanceOf(IntegrationError);
  });
});
