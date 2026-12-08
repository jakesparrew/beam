import { expect, it } from "vitest";
import { minutesLeft } from "./server/campaigns";

it("estimates the minutes left from the pace so far, and only while sending", () => {
  const startedAt = new Date("2026-12-07T10:00:00Z");
  const now = new Date("2026-12-07T10:02:00Z");
  expect(minutesLeft({ status: "sending", startedAt, total: 400, done: 100 }, now)).toBe(6);
  expect(minutesLeft({ status: "sending", startedAt, total: 400, done: 0 }, now)).toBeNull();
  expect(minutesLeft({ status: "sending", startedAt, total: 400, done: 400 }, now)).toBeNull();
  expect(minutesLeft({ status: "scheduled", startedAt: null, total: 400, done: 0 }, now)).toBeNull();
});
