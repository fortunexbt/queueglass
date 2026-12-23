// Neck width stands for capacity against what the step is asked to do, so the same width means
// the same strain at every step. The demand is the original line's, so a neck you drag moves
// and the ones you leave alone don't.
import { openDaysPerWeek } from "../engine/calendar.ts";
import { type Line, CAPACITY_RANGE } from "../engine/line.ts";
import { periodDays } from "../engine/simulate.ts";
import { NECK_RANGE } from "./geometry.ts";

const SCALE = 10;
const CURVE = 0.6;

/** Items a working day asks of each step. */
export function demands(line: Line) {
  const perDay = line.arrivals.reduce((sum, count) => sum + count, 0) / (line.arrivals.length * periodDays(line));
  return line.steps.map((step) => Math.max(0.01, ((perDay * 7) / 5) * step.visits));
}

const perOpenDay = (line: Line, step: number) => (line.unit === "week" ? 1 / openDaysPerWeek(line.steps[step].open) : 1);

export function neckOf(line: Line, step: number, demand: number) {
  const strain = (line.steps[step].capacity * perOpenDay(line, step)) / demand;
  return Math.min(NECK_RANGE[1], Math.max(NECK_RANGE[0], 2 + SCALE * strain ** CURVE));
}

export function capacityOf(line: Line, step: number, demand: number, neck: number) {
  const strain = ((Math.min(NECK_RANGE[1], Math.max(NECK_RANGE[0], neck)) - 2) / SCALE) ** (1 / CURVE);
  const capacity = (strain * demand) / perOpenDay(line, step);
  const rounded = capacity < 10 ? Math.round(capacity * 10) / 10 : Math.round(capacity);
  return Math.min(CAPACITY_RANGE[1], Math.max(CAPACITY_RANGE[0], rounded));
}
