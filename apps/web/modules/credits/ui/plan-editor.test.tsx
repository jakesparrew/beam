// @vitest-environment jsdom
/** The one form of a membership plan: live preview, the choice between sessions, missing languages, what is sent, read-only prices. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOCALES, type Locale } from "@beam/core/i18n";
import type { Plan } from "../server/plans";

const push = vi.fn();
const savePlan = vi.fn<(input: Record<string, unknown>) => Promise<unknown>>();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
vi.mock("../actions", () => ({ savePlan: (input: Record<string, unknown>) => savePlan(input), adjustGrant: vi.fn(), updateGrantNote: vi.fn() }));
// Radix measures its controls; jsdom has no ResizeObserver.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
const { creditsLabels } = await import("../queries");
const { PlanEditor } = await import("./plan-editor");

const all = (s: string) => ({ "nl-BE": `${s} nl`, "fr-BE": `${s} fr`, en: s });
const salt = { productId: "00000000-0000-4000-8000-000000000001", sku: "SALT", name: { "nl-BE": "Zout", "fr-BE": "Sel", en: "Salt" } };
const gold: Plan = {
  productId: "00000000-0000-4000-8000-000000000002",
  sku: "PLAN-GOLD",
  name: all("Gold"),
  description: all("For regulars"),
  amountCents: 39_650,
  interval: "year",
  isActive: true,
  isShopVisible: true,
  dayUnits: 4,
  nightUnits: 0,
  choice: "both",
  discounts: { sessions: 20, packages: 20, products: 0, events: 12.5 },
  productDiscounts: [],
  benefits: [{ id: "00000000-0000-4000-8000-000000000003", text: all("Free tea") }, { id: "00000000-0000-4000-8000-000000000004", text: all("Monthly draw") }],
  activeMembers: 2,
  hasMembers: true,
  version: "v1",
};

function show(plan: Plan | null, canPrice = true, locale: Locale = "en") {
  render(
    <PlanEditor
      plan={plan}
      products={[salt]}
      canPrice={canPrice}
      locale={locale}
      labels={creditsLabels(locale, ["admin.common", "admin.plans", "errors", "enum.discount_scope"])}
      texts={Object.fromEntries(LOCALES.map((l) => [l, creditsLabels(l, ["plan_text"])])) as Record<Locale, Record<string, string>>}
    />,
  );
}
const preview = () => within(screen.getByRole("region", { name: "What clients see" })).getAllByRole("listitem").map((li) => li.textContent?.replace("✓", "").trim());
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(() => {
  cleanup();
  push.mockClear();
  savePlan.mockReset();
});

describe("PlanEditor", () => {
  it("previews the plan while it is edited and sends the whole plan in one save", async () => {
    savePlan.mockResolvedValue({ ok: true, data: { productId: gold.productId } });
    show(gold);
    expect(preview()).toEqual(["4 free day sessions per year", "20% off day and night sessions and packages", "12.5% off events", "Free tea", "Monthly draw"]);
    expect(screen.queryByRole("radio", { name: /One or the other/ })).toBeNull();

    click("One more: Nights");
    fireEvent.click(screen.getByRole("radio", { name: /One or the other/ }));
    type("Packages", "");
    click("Discount on one product");
    type("Product", salt.productId);
    type("Discount on this product in %", "30");
    click("Move up: Monthly draw");
    click("Remove: Free tea");
    expect(preview()).toEqual(["4 free day sessions or 1 free night per year", "30% off Salt", "20% off day and night sessions", "12.5% off events", "Monthly draw"]);

    click("Save");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/memberships/plans"));
    expect(savePlan).toHaveBeenCalledExactlyOnceWith({
      productId: gold.productId,
      version: "v1",
      sale: { name: gold.name, description: gold.description, amountCents: 39_650, interval: "year", isActive: true },
      dayUnits: 4,
      nightUnits: 1,
      choice: "either",
      discounts: { sessions: 20, packages: 0, products: 0, events: 12.5 },
      productDiscounts: [{ productId: salt.productId, pct: 30 }],
      benefits: [gold.benefits[1]],
    });
  });

  it("opens the language with missing texts instead of saving", () => {
    show(null);
    type("Name", "Silver");
    type("Price (€)", "39,50");
    click("Save");
    expect(savePlan).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Texts still missing: Nederlands.");
    expect(screen.getByRole("button", { name: /Nederlands/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("");
    expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).toBe("true");
    type("Name", "Zilver");
    expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).toBeNull();
  });

  it("refuses a price or percentage that is not a number, also '1.250'", () => {
    show(gold);
    type("Price (€)", "1.250");
    type("Events", "120");
    click("Save");
    expect(savePlan).not.toHaveBeenCalled();
    expect(screen.getByText("Enter an amount, for example 396 or 39.50.")).toBeTruthy();
    expect(screen.getByText("Enter a number from 0 to 100.")).toBeTruthy();
  });

  it("without price rights shows name, price and sale read-only and does not send them", async () => {
    savePlan.mockResolvedValue({ ok: false, error: { code: "conflict", message: "stale_version" } });
    show(gold, false);
    for (const label of ["Name", "Short description", "Price (€)"]) expect(screen.getByLabelText<HTMLInputElement>(label).readOnly, label).toBe(true);
    expect(screen.getByLabelText<HTMLSelectElement>("Period").disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("switch", { name: "On sale" }).disabled).toBe(true);
    expect(screen.getByText(/permission to manage prices/)).toBeTruthy();
    click("Save");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Someone else changed this/));
    expect(savePlan.mock.calls[0]![0]).not.toHaveProperty("sale");
    expect(push).not.toHaveBeenCalled();
  });
});
