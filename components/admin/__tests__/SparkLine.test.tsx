// L-001: the y-axis starts at zero, so the line's height is honest (no axis labels).

import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";

import SparkLine from "@/components/admin/SparkLine";

function ys(values: number[]): number[] {
  const { container } = render(
    <SparkLine points={values.map((value, i) => ({ label: `M${i}`, value }))} ariaLabel="chart" />
  );
  return container
    .querySelector("polyline")!
    .getAttribute("points")!
    .split(" ")
    .map((p) => Number(p.split(",")[1]));
}

// viewBox is 56 high with 4 of padding: zero is y=52, the peak is y=4.
describe("SparkLine y-axis baseline", () => {
  it("draws 1000 to 1010 as nearly level, not a floor-to-ceiling climb", () => {
    const [first, last] = ys([1000, 1010]);
    expect(last).toBe(4);
    expect(first! - last!).toBeLessThan(1);
  });

  it("does not draw the lowest non-zero month where zero would be", () => {
    expect(ys([90_000, 180_000])).toEqual([28, 4]);
  });

  it("puts an all-zero series flat on the baseline", () => {
    expect(ys([0, 0, 0])).toEqual([52, 52, 52]);
  });
});

describe("SparkLine x-axis", () => {
  const points = Array.from({ length: 12 }, (_, i) => ({ label: `M${i + 1}`, value: i }));

  it("spreads the 12 points left to right", () => {
    const { container } = render(<SparkLine points={points} ariaLabel="chart" />);
    const xs = container
      .querySelector("polyline")!
      .getAttribute("points")!
      .split(" ")
      .map((p) => Number(p.split(",")[0]));
    expect(xs).toHaveLength(12);
    xs.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(xs[i]!));
  });

  it("shows the first and last month under the line", () => {
    const { getByText } = render(<SparkLine points={points} ariaLabel="chart" />);
    expect(getByText("M1")).toBeVisible();
    expect(getByText("M12")).toBeVisible();
  });
});
