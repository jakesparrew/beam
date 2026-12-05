// @vitest-environment jsdom
/**
 * The portal's "Today" card: done count, streak (hidden at 0), the week strip with screen-reader
 * text, the complete state, and optimistic ticking with rollback when the action fails.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DAILY_HABITS, habitDay } from "@beam/core/booking";
import { translator } from "@/lib/i18n";
import { HabitsToday } from "./wellbeing";

afterEach(cleanup);

const NOW = new Date("2026-11-25T09:00:00Z"); // Wed 25 Nov, 10:00 Brussels
const DAILY = ["water", "rest", "walk", "screens_off"];
const day = (ticks: Record<string, string[]>) =>
  habitDay({ now: NOW, habits: DEFAULT_DAILY_HABITS.habits, sessionDates: new Set(), ticks: new Map(Object.entries(ticks).map(([d, k]) => [d, new Set(k)])) });

describe("HabitsToday", () => {
  it("shows the date, the done count, the rows as checkboxes and the week strip", () => {
    const toggle = vi.fn();
    const { container } = render(
      <HabitsToday habits={day({ "2026-11-23": DAILY, "2026-11-24": DAILY, "2026-11-25": ["water"] })} toggle={toggle} locale="nl-BE" tr={translator("nl-BE")} />,
    );
    expect(screen.getByRole("heading", { name: "Vandaag" })).toBeTruthy();
    expect(container.querySelector("[data-habits-progress]")?.textContent).toBe("1 van 4 gedaan");
    expect(container.querySelector("[data-habits-streak]")?.textContent).toContain("2 dagen");
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((b) => b.getAttribute("aria-label"))).toEqual(["Drink 2 liter water", "20 minuten rust", "Een wandeling buiten", "Geen schermen het laatste uur"]);
    expect(boxes.map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "false", "false", "false"]);
    const strip = screen.getByRole("list", { name: "Deze week" });
    expect(strip.querySelectorAll("li")).toHaveLength(7);
    expect(strip.textContent).toContain("maandag: alles gedaan");
    expect(strip.textContent).toContain("woensdag: vandaag");
    expect(strip.textContent).toContain("zondag: nog te komen");
    expect(container.querySelectorAll("[data-complete]")).toHaveLength(2);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("hides the streak at 0 and shows nothing when no habit shows today", () => {
    const { container } = render(<HabitsToday habits={day({})} toggle={vi.fn()} locale="en" tr={translator("en")} />);
    expect(container.querySelector("[data-habits-progress]")?.textContent).toBe("0 of 4 done");
    expect(container.querySelector("[data-habits-streak]")).toBeNull();
    cleanup();
    const empty = { ...day({}), items: [], total: 0 };
    expect(render(<HabitsToday habits={empty} toggle={vi.fn()} locale="en" tr={translator("en")} />).container.innerHTML).toBe("");
  });

  it("ticks optimistically; the last tick completes the day, adds it to the streak and says so", async () => {
    const toggle = vi.fn().mockResolvedValue({ ok: true });
    const { container } = render(<HabitsToday habits={day({ "2026-11-24": DAILY, "2026-11-25": ["water", "rest", "walk"] })} toggle={toggle} locale="fr-BE" tr={translator("fr-BE")} />);
    expect(container.querySelector("[data-habits-streak]")?.textContent).toContain("1 jour");
    fireEvent.click(screen.getByRole("checkbox", { name: "Pas d'écrans la dernière heure" }));
    expect(screen.getByRole("checkbox", { name: "Pas d'écrans la dernière heure" }).getAttribute("aria-checked")).toBe("true");
    expect(toggle).toHaveBeenCalledWith({ habitKey: "screens_off", onDate: "2026-11-25", done: true });
    expect(container.querySelector("[data-habits-progress]")?.textContent).toBe("Fait : 4 sur 4");
    expect(screen.getByRole("status").textContent).toBe("Très bien, tout est fait pour aujourd'hui");
    expect(container.querySelector("[data-habits-streak]")?.textContent).toContain("2 jours");
    expect(container.querySelector('[data-day="2026-11-25"]')?.hasAttribute("data-complete")).toBe(true);
    await waitFor(() => expect(toggle).toHaveBeenCalledTimes(1));
  });

  it("rolls back and shows an error when the action fails", async () => {
    const toggle = vi.fn().mockResolvedValue({ ok: false });
    render(<HabitsToday habits={day({})} toggle={toggle} locale="en" tr={translator("en")} />);
    const box = screen.getByRole("checkbox", { name: "A walk outside" });
    fireEvent.click(box);
    expect(box.getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(box.getAttribute("aria-checked")).toBe("false"));
    expect(screen.getByRole("alert").textContent).toBe("Not saved. Please try again.");
  });
});
