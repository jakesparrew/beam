import { describe, expect, it } from "vitest";
import { bandFor, FEW_SEATS_THRESHOLD } from "./availability";

describe("bandFor (rule 30)", () => {
  it("pins the shared threshold", () => {
    expect(FEW_SEATS_THRESHOLD).toBe(3);
  });

  it.each([
    [0, 20, "full"],
    [1, 20, "few"],
    [3, 20, "few"],
    [4, 20, "available"],
    [9, 100, "available"],
  ] as const)("%i of %i seats -> %s", (bookable, capacity, band) => {
    expect(bandFor({ bookable, capacity, reason: "ok" })).toBe(band);
  });

  it("reason full wins over seats left", () => {
    expect(bandFor({ bookable: 12, capacity: 20, reason: "full" })).toBe("full");
    expect(bandFor({ bookable: -1, capacity: 20, reason: "ok" })).toBe("full");
  });
});
