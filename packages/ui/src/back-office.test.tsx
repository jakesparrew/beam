import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ChartCard, HatchedBar, MiniProgress, SegmentedTabs, StackedBar, StatCard, StatusPill } from "./back-office";

afterEach(cleanup);

describe("back-office primitives", () => {
  it("StatCard shows the figure, the info hint as an accessible name and the delta direction", () => {
    render(<StatCard label="Occupancy" value="42%" unit="8 of 19" info="Booked places of the day" delta={{ direction: "down", value: "−3", label: "vs last week" }} />);
    expect(screen.getByText("42%")).toHaveAttribute("data-slot", "stat-value");
    expect(screen.getByRole("img", { name: "Booked places of the day" })).toBeInTheDocument();
    const delta = document.querySelector('[data-slot="stat-delta"]')!;
    expect(delta).toHaveAttribute("data-direction", "down");
    expect(delta).toHaveTextContent("−3 vs last week");
  });

  it("ChartCard is labelled by its title", () => {
    render(
      <ChartCard title="Revenue" titleId="rev" subtitle="This month">
        <p>body</p>
      </ChartCard>,
    );
    expect(screen.getByRole("region", { name: "Revenue" })).toContainElement(screen.getByText("body"));
  });

  it("StatusPill keeps the word next to the coloured dot", () => {
    render(<StatusPill tone="ok">Paid</StatusPill>);
    expect(screen.getByText("Paid")).toHaveAttribute("data-slot", "status-pill");
  });

  it("SegmentedTabs marks only the active link", () => {
    render(
      <SegmentedTabs
        label="View"
        current="page"
        data-testid="view"
        items={[
          { key: "day", label: "Day", href: "?v=day", active: false },
          { key: "week", label: "Week", href: "?v=week", active: true, count: 3 },
        ]}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "View" });
    expect(nav).toHaveAttribute("data-testid", "view");
    expect(within(nav).getByRole("link", { name: "Week 3" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Day" })).not.toHaveAttribute("aria-current");
  });

  it("HatchedBar fills its share, keeps a sliver for one booking and clamps at full", () => {
    const fill = (el: HTMLElement) => (el.firstElementChild as HTMLElement).style;
    const { container, rerender } = render(<HatchedBar value={7} max={14} orientation="vertical" />);
    expect(fill(container.firstElementChild as HTMLElement).height).toBe("50%");
    rerender(<HatchedBar value={1} max={100} />);
    expect(fill(container.firstElementChild as HTMLElement).width).toBe("4%");
    rerender(<HatchedBar value={20} max={14} />);
    expect(fill(container.firstElementChild as HTMLElement).width).toBe("100%");
  });

  it("MiniProgress lights its share of ticks and names itself", () => {
    render(<MiniProgress value={3} max={5} label="3 of 5" />);
    const bar = screen.getByRole("img", { name: "3 of 5" });
    expect(bar.children).toHaveLength(5);
    expect([...bar.children].filter((c) => !c.className.includes("--bo-track"))).toHaveLength(3);
  });

  it("StackedBar draws only the parts with a value but lists every part in the legend", () => {
    const { container } = render(
      <StackedBar
        total={10}
        segments={[
          { key: "a", label: "Sessions", value: 6, color: "red", display: "€6" },
          { key: "b", label: "Events", value: 0, color: "blue", display: "€0" },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    const bars = container.querySelector('[aria-hidden="true"]')!.children;
    expect(bars).toHaveLength(2); // the sessions part and the hatched rest
  });
});
