/**
 * The WebinarGeek fake: records subscriptions per broadcast (one per email) and answers with the
 * broadcasts and viewing results a test or the demo seed puts in (`setBroadcast`, `setViewer`).
 * A broadcast nobody described exists, is planned and has not ended, so a sync changes nothing.
 */
import { digestRequest } from "../_shared/digest";
import { errorFromStatus } from "../_shared/errors";
import { trackCall } from "../_shared/timeout";
import { noopOnCall, type OnCall } from "../_shared/types";
import type { WebinarGeekBroadcast, WebinarGeekClient, WebinarGeekSetup, WebinarGeekSubscriber, WebinarGeekSubscription, WebinarGeekViewer } from "./client";

export type WebinarGeekFake = WebinarGeekClient & {
  readonly subscriptions: Array<WebinarGeekSubscriber & { broadcastId: string; unsubscribed?: boolean } & WebinarGeekSubscription>;
  setBroadcast(broadcast: Partial<WebinarGeekBroadcast> & { id: string }): void;
  /** Results of one person; matched to a subscription by email, or a person only WebinarGeek knows. */
  setViewer(broadcastId: string, viewer: Partial<WebinarGeekViewer> & { email: string }): void;
  setSetup(setup: WebinarGeekSetup): void;
  failNext(status?: number): void;
  reset(): void;
};

const emptyViewer = (id: string, email: string): WebinarGeekViewer => ({
  id,
  email,
  firstName: null,
  lastName: null,
  phone: null,
  externalId: null,
  unsubscribed: false,
  createdAt: null,
  watchedLive: false,
  watchedReplay: false,
  watchStartAt: null,
  watchSec: 0,
  replayStartAt: null,
  replaySec: 0,
  utm: {},
  sessions: [],
  replaySessions: [],
  polls: [],
  evaluation: [],
  ctas: [],
  questions: [],
});

export function createWebinarGeekFake(options: { onCall?: OnCall } = {}): WebinarGeekFake {
  const onCall = options.onCall ?? noopOnCall;
  const subscriptions: WebinarGeekFake["subscriptions"] = [];
  const broadcasts = new Map<string, WebinarGeekBroadcast>();
  const results = new Map<string, Partial<WebinarGeekViewer> & { email: string }>();
  let setup: WebinarGeekSetup = { requiredFields: [], activeMails: [] };
  const failures: number[] = [];
  let lastId = 0;

  const call = <T>(operation: string, method: "GET" | "POST", path: string, value: () => T): Promise<T> =>
    trackCall(onCall, { provider: "webinargeek", operation, requestDigest: digestRequest({ method, path }) }, () => {
      const status = failures.shift();
      if (status !== undefined) throw errorFromStatus("webinargeek", operation, status);
      return { value: value(), statusCode: method === "POST" ? 201 : 200 };
    });
  const blank = (id: string): WebinarGeekBroadcast => ({
    id,
    webinarId: "1",
    title: "Webinar",
    url: "https://fake.webinargeek.com/webinar",
    startsAt: null,
    estimatedSec: 3600,
    hasEnded: false,
    cancelled: false,
    startedAt: null,
    endedAt: null,
    durationSec: null,
    replayAvailable: false,
    replayUntilAt: null,
    summary: null,
  });
  const viewersOf = (broadcastId: string): WebinarGeekViewer[] =>
    subscriptions
      .filter((s) => s.broadcastId === broadcastId)
      .map((s) => ({
        ...emptyViewer(s.id, s.email),
        firstName: s.firstName,
        lastName: s.lastName ?? null,
        externalId: s.externalId ?? null,
        unsubscribed: s.unsubscribed ?? false,
        ...results.get(`${broadcastId}:${s.email.toLowerCase()}`),
        id: s.id,
      }));
  const subscribe = (broadcastId: string, subscriber: WebinarGeekSubscriber): WebinarGeekSubscription => {
    const email = subscriber.email.toLowerCase();
    let found = subscriptions.find((s) => s.broadcastId === broadcastId && s.email.toLowerCase() === email && !s.unsubscribed);
    if (!found) {
      const id = String(++lastId);
      found = { ...subscriber, broadcastId, id, watchUrl: `https://fake.webinargeek.com/watch/${broadcastId}/${id}` };
      subscriptions.push(found);
    }
    return { id: found.id, watchUrl: found.watchUrl };
  };

  return {
    subscriptions,
    account: () => call("account.get", "GET", "/account", () => ({ name: "BEAM (fake)" })),
    subscribe: (broadcastId, subscriber) => call("subscriptions.create", "POST", `/broadcasts/${broadcastId}/subscriptions`, () => subscribe(broadcastId, subscriber)),
    unsubscribe: (id) =>
      call("subscriptions.unsubscribe", "POST", `/subscriptions/${id}/unsubscribe`, () => {
        const s = subscriptions.find((x) => x.id === id);
        if (s) s.unsubscribed = true;
      }),
    listBroadcasts: () => call("webinars.list", "GET", "/webinars", () => [...broadcasts.values()].sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0))),
    getBroadcast: (id) => call("broadcasts.get", "GET", `/broadcasts/${id}`, () => broadcasts.get(id) ?? blank(id)),
    getSetup: (id) => call("webinars.get", "GET", `/webinars/${id}`, () => setup),
    listSubscriptions: (broadcastId, page) => call("subscriptions.list", "GET", "/subscriptions", () => ({ viewers: page === 1 ? viewersOf(broadcastId) : [], hasMore: false })),
    getSubscription: (id) =>
      call("subscriptions.get", "GET", `/subscriptions/${id}`, () => {
        const s = subscriptions.find((x) => x.id === id);
        if (!s) throw errorFromStatus("webinargeek", "subscriptions.get", 404);
        return viewersOf(s.broadcastId).find((v) => v.id === id)!;
      }),
    setBroadcast(b) {
      broadcasts.set(b.id, { ...(broadcasts.get(b.id) ?? blank(b.id)), ...b });
    },
    setViewer(broadcastId, viewer) {
      subscribe(broadcastId, { email: viewer.email, firstName: viewer.firstName ?? viewer.email.split("@")[0]!, lastName: viewer.lastName ?? null });
      results.set(`${broadcastId}:${viewer.email.toLowerCase()}`, viewer);
    },
    setSetup(next) {
      setup = next;
    },
    failNext(status = 500) {
      failures.push(status);
    },
    reset() {
      subscriptions.length = 0;
      broadcasts.clear();
      results.clear();
      failures.length = 0;
    },
  };
}
