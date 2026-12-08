// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AvailabilityWeeks, monthCells, type Week, type WeekDay } from "./availability-week";

afterEach(cleanup);

/** Four weeks from Thursday 10 December 2026; two times a day, none on Tuesdays. */
const day = (n: number): WeekDay => {
  const d = new Date(Date.UTC(2026, 11, 10 + n, 12));
  const key = d.toISOString().slice(0, 10);
  const slots = d.getUTCDay() === 2 ? [] : ["10:00", "13:00"].map((time) => ({ sessionId: `${key}-${time}`, startsAt: `${key}T${time}:00Z`, time, band: "available", bandLabel: "Vrij", href: `/nl/book/${key}-${time.slice(0, 2)}?package=P5` }));
  return { key, weekday: "x", day: String(d.getUTCDate()), month: "dec", slots };
};
const weeks: Week[] = [0, 1, 2, 3].map((w) => ({ label: `week ${w + 1}`, days: Array.from({ length: 7 }, (_, d) => day(w * 7 + d)) }));
const labels = { prev: "Vorige week", next: "Volgende week", prevMonth: "Vorige maand", nextMonth: "Volgende maand", closed: "Gesloten", view: "Weergave", week: "Week", month: "Maand" };
const pick = { continue: ["Verder met 1", "Verder met 2"], clear: "Wissen", limit: "Tot 2 momenten" };

describe("the calendar", () => {
  it("lays a month out Monday first", () => {
    expect(monthCells("2026-12").slice(0, 3)).toEqual([null, "2026-12-01", "2026-12-02"]);
    expect(monthCells("2026-12")).toHaveLength(32);
    expect(monthCells("2027-02").filter(Boolean)).toHaveLength(28);
  });

  it("switches between week and month, and picks over both up to the limit", () => {
    render(<AvailabilityWeeks weeks={weeks} night={false} locale="nl-BE" labels={labels} pick={pick} />);
    expect(screen.getByText("week 1")).toBeTruthy();
    fireEvent.click(screen.getByTestId("pick-2026-12-11-10:00"));

    fireEvent.click(screen.getByText("Maand"));
    expect(screen.getByText("december 2026")).toBeTruthy();
    expect(screen.getByTestId<HTMLButtonElement>("day-2026-12-09").disabled).toBe(true); // past
    expect(screen.getByTestId<HTMLButtonElement>("day-2026-12-15").disabled).toBe(true); // closed
    fireEvent.click(screen.getByLabelText("Volgende maand"));
    expect(screen.getByText("januari 2027")).toBeTruthy();
    expect(screen.getByLabelText<HTMLButtonElement>("Volgende maand").disabled).toBe(true);
    fireEvent.click(screen.getByTestId("day-2027-01-02"));
    fireEvent.click(screen.getByTestId("pick-2027-01-02-13:00"));

    const go = screen.getByTestId("pick-continue");
    expect(go.textContent).toContain("Verder met 2");
    expect(go.getAttribute("href")).toBe("/nl/book/2026-12-11-10?package=P5&more=2027-01-02-13%3A00");
    expect(screen.getByText("Tot 2 momenten")).toBeTruthy();
    expect(screen.getByTestId<HTMLButtonElement>("pick-2027-01-02-10:00").disabled).toBe(true);

    fireEvent.click(screen.getByText("Week"));
    expect(screen.getByText("week 4")).toBeTruthy(); // the week of the day last seen
  });
});
