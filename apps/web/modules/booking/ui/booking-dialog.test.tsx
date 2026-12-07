// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin", useRouter: () => ({}) }));
vi.mock("../actions/manual", () => ({}));
vi.mock("../actions/bookings", () => ({}));

const { bookingClick } = await import("./booking-dialog");
const { defaultPay } = await import("./booking-flow");

describe("which clicks open the booking pop-up", () => {
  afterEach(() => document.body.replaceChildren());
  const click = (href: string, init: MouseEventInit = {}, target = "") => {
    document.body.innerHTML = `<a href="${href}" target="${target}"><span>Book</span></a>`;
    let hit: ReturnType<typeof bookingClick> = null;
    const listen = (e: MouseEvent) => {
      hit = bookingClick(e);
      e.preventDefault();
    };
    document.addEventListener("click", listen, { capture: true, once: true });
    document.querySelector("span")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
    return hit;
  };

  it("opens for every plain click on a new-booking link, with its client and session", () => {
    expect(click("/admin/bookings/new")).toEqual({});
    expect(click("/admin/bookings/new?personId=p&sessionId=s")).toEqual({ personId: "p", sessionId: "s" });
  });

  it("leaves other links, new tabs and modified clicks to the browser", () => {
    expect(click("/admin/bookings")).toBeNull();
    expect(click("/admin/bookings/new", { ctrlKey: true })).toBeNull();
    expect(click("/admin/bookings/new", {}, "_blank")).toBeNull();
    expect(click("https://example.com/admin/bookings/new")).toBeNull();
  });
});

it("preselects a session from the package, else paying on arrival, else the till", () => {
  const s = { isFree: false, canPayCredit: true, credits: 2, canPayAtDesk: true, canPayOrder: true };
  expect(defaultPay(s)).toBe("credit");
  expect(defaultPay({ ...s, credits: 0 })).toBe("desk");
  expect(defaultPay({ ...s, credits: null, canPayAtDesk: false })).toBe("order");
  expect(defaultPay({ ...s, isFree: true })).toBe("free");
});
