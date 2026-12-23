import { t } from "@/messages/en";

/**
 * L-001 — a 12-point server-rendered line chart (design §7 approach A, §8.2).
 *
 * Inline SVG, no chart library and no client JavaScript. Deliberately simple:
 * no tooltips and no axes. The SQL layer is unchanged if a richer chart is
 * wanted later — only this component swaps.
 *
 * Accessibility: the <svg> carries an accessible name, and a visually-hidden
 * sentence repeats the first and last value, so the chart is never information
 * that only sighted users get.
 */

export interface SparkLinePoint {
  label: string;
  value: number;
}

interface SparkLineProps {
  points: SparkLinePoint[];
  /** Accessible name for the chart. */
  ariaLabel: string;
  /** Formats a value for the visually-hidden summary. */
  formatValue?: (value: number) => string;
}

const WIDTH = 300;
const HEIGHT = 56;
const PAD = 4;

export default function SparkLine({ points, ariaLabel, formatValue }: SparkLineProps) {
  if (points.length === 0) return null;

  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;

  const stepX = points.length > 1 ? (WIDTH - PAD * 2) / (points.length - 1) : 0;

  const coords = points.map((point, i) => {
    const x = PAD + i * stepX;
    // A flat series (every value equal, including a brand-new site's zeros)
    // draws a straight line through the middle rather than dividing by zero.
    const y =
      span === 0
        ? HEIGHT / 2
        : HEIGHT - PAD - ((point.value - min) / span) * (HEIGHT - PAD * 2);
    return `${round(x)},${round(y)}`;
  });

  const first = points[0];
  const last = points[points.length - 1];
  const fmt = formatValue ?? ((v: number) => v.toLocaleString("en-LK"));

  return (
    <div className="mt-3">
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="h-14 w-full text-primary"
      >
        <polyline
          points={coords.join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <p className="sr-only">
        {t("admin.dashboard.chart_summary", {
          first: fmt(first.value),
          firstMonth: first.label,
          last: fmt(last.value),
          lastMonth: last.label,
        })}
      </p>

      <p className="mt-1 flex justify-between text-[10px] text-muted-foreground" aria-hidden="true">
        <span>{first.label}</span>
        <span>{last.label}</span>
      </p>
    </div>
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
