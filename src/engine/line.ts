import { EVERY_DAY, type OpenDays } from "./calendar.ts";

export const STEP_COUNT = [1, 8] as const;
export const CAPACITY_RANGE = [0.1, 99_999] as const;
export const HANDS_RANGE = [1, 400] as const;
export const VARIATION_RANGE = [0, 2] as const;
export const AWAY_RANGE = [0, 3650] as const;
export const SPREAD_RANGE = [0, 3] as const;
export const MAX_PERIODS = 1000;
export const NAME_LENGTH = 24;

export type Unit = "day" | "week";
export type Step = {
  name: string;
  /** Items finished per period when there is always work: per open day, or per week. */
  capacity: number;
  /** Items worked on at once. Each takes `hands / capacity` periods on average. */
  hands: number;
  /** Share of items that visit this step, 0 to 1. */
  visits: number;
  open: OpenDays;
  /** Coefficient of variation of job sizes: 0 all alike, 1 exponential. */
  variation: number;
  /**
   * Days an item spends at this step that no capacity here touches: waiting on a supplier, a
   * customer, a payment term. The median, and the spread (sigma) of a lognormal around it.
   */
  away: number;
  awaySpread: number;
  /** When inferred, evenly spaced percentiles of that wait in days, in place of the lognormal. */
  shape?: number[];
};
export type Line = {
  steps: Step[];
  /** Most items at each step after the first, waiting or being worked on. */
  wipLimit: number | null;
  arrivals: number[];
  unit: Unit;
  /** ISO date of the first period, or null when only counts are known. */
  start: string | null;
};

export type LineInput = {
  steps?: Partial<Record<keyof Step, unknown>>[];
  wipLimit?: unknown;
  arrivals?: unknown[];
  unit?: unknown;
  start?: string | null;
};

const blank = (value: unknown) => value === null || value === undefined || value === "";

function clamp(value: unknown, [min, max]: readonly [number, number], digits = 0) {
  const scale = 10 ** digits;
  const number = Math.floor(Number(value) * scale + 1e-9) / scale;
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : null;
}

/** Clamp a line to what the engine accepts, or return null when it can't be run. */
export function normalizeLine(input: LineInput): Line | null {
  const steps: Step[] = [];
  for (const [index, step] of (input.steps ?? []).slice(0, STEP_COUNT[1]).entries()) {
    const capacity = blank(step.capacity) ? null : clamp(step.capacity, CAPACITY_RANGE, 1);
    if (capacity === null) return null;
    const open = Number(step.open ?? EVERY_DAY) & EVERY_DAY;
    steps.push({
      name: String(step.name ?? "").trim().slice(0, NAME_LENGTH) || `Step ${index + 1}`,
      capacity,
      hands: clamp(step.hands ?? 1, HANDS_RANGE) ?? 1,
      visits: clamp(step.visits ?? 1, [0.01, 1], 2) ?? 1,
      open: open || EVERY_DAY,
      variation: clamp(step.variation ?? 1, VARIATION_RANGE, 2) ?? 1,
      away: clamp(step.away ?? 0, AWAY_RANGE, 2) ?? 0,
      awaySpread: clamp(step.awaySpread ?? 0, SPREAD_RANGE, 2) ?? 0,
    });
  }
  if (steps.length < STEP_COUNT[0]) return null;
  const arrivals = (input.arrivals ?? []).slice(0, MAX_PERIODS).map((count) => clamp(count, [0, 1e7]));
  if (!arrivals.length || arrivals.some((count) => count === null)) return null;
  return {
    steps,
    wipLimit: blank(input.wipLimit) ? null : clamp(input.wipLimit, [1, 99_999]),
    arrivals: arrivals as number[],
    unit: input.unit === "week" ? "week" : "day",
    start: input.start ?? null,
  };
}
