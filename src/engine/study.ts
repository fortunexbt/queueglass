// Questions asked of many runs. Every comparison replays the same draws (see random.ts), so a
// lever's effect is measured item against item instead of average against average.
import { DAY_NAMES, type OpenDays, WEEKDAYS, calendar, isOpen, openDaysPerWeek } from "./calendar.ts";
import { type Line } from "./line.ts";
import { type Draw, type Run, dailyRate, draw, firstWeekday, periodDays, simulate } from "./simulate.ts";

/** The share of items the page calls "slow": the slowest 15 in 100 take longer than this. */
export const SLOW = 0.85;
const DOTS = 100;

export type Spread = {
  mean: number;
  p50: number;
  p85: number;
  p95: number;
  /** 100 evenly spaced percentiles, so each stands for one item in a hundred. */
  dots: number[];
};

export type StepStudy = {
  /** Work asked of the step as a share of what it can finish while open. */
  load: number;
  /** Mean days at the step, and how those split up. */
  days: number;
  /** Out of everyone's hands, which no capacity here changes. */
  away: number;
  closed: number;
  queued: number;
  blocked: number;
};

export type Study = {
  runs: number;
  spread: Spread;
  steps: StepStudy[];
};

const quantile = (sorted: ArrayLike<number>, share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];

/** Work arriving at each step as a share of what the step can finish. */
export function loads(line: Line) {
  const days = line.arrivals.length * periodDays(line);
  const perDay = line.arrivals.reduce((sum, count) => sum + count, 0) / days;
  return line.steps.map((step, index) => (perDay * step.visits * 7) / (dailyRate(line, index) * openDaysPerWeek(step.open)));
}

export function timesThrough(run: Run) {
  const times = new Float64Array(run.count);
  for (let item = 0; item < run.count; item += 1) times[item] = run.done[item] - run.arrive[item];
  return times;
}

export class Collector {
  private times: Float64Array[] = [];
  private totals: { days: number; away: number; closed: number; queued: number; blocked: number; visits: number }[];
  private line: Line;

  constructor(line: Line) {
    this.line = line;
    this.totals = line.steps.map(() => ({ days: 0, away: 0, closed: 0, queued: 0, blocked: 0, visits: 0 }));
  }

  add(run: Run) {
    const { line } = this;
    this.times.push(timesThrough(run));
    const weekday = firstWeekday(line);
    for (const [step, total] of this.totals.entries()) {
      const { openTime } = calendar(line.steps[step].open, weekday);
      for (let item = 0; item < run.count; item += 1) {
        const enter = run.enter[step][item];
        if (Number.isNaN(enter)) continue;
        const begin = run.begin[step][item];
        const leave = run.leave[step][item];
        const ready = run.ready[step][item];
        const open = openTime(begin) - openTime(ready);
        total.away += ready - enter;
        total.visits += 1;
        total.days += leave - enter;
        total.blocked += leave - run.finish[step][item];
        total.queued += open;
        total.closed += begin - ready - open;
      }
    }
  }

  result(): Study {
    const all = new Float64Array(this.times.reduce((sum, times) => sum + times.length, 0));
    let at = 0;
    for (const times of this.times) {
      all.set(times, at);
      at += times.length;
    }
    const load = loads(this.line);
    return {
      runs: this.times.length,
      spread: spreadOf(all),
      steps: this.totals.map(({ visits, days, away, closed, queued, blocked }, step) => {
        const share = (value: number) => (visits ? value / visits : 0);
        return { load: load[step], days: share(days), away: share(away), closed: share(closed), queued: share(queued), blocked: share(blocked) };
      }),
    };
  }
}

export function spreadOf(times: Float64Array): Spread {
  const sorted = times.slice().sort();
  if (!sorted.length) return { mean: 0, p50: 0, p85: 0, p95: 0, dots: new Array(DOTS).fill(0) };
  let sum = 0;
  for (const time of sorted) sum += time;
  return {
    mean: sum / sorted.length,
    p50: quantile(sorted, 0.5),
    p85: quantile(sorted, SLOW),
    p95: quantile(sorted, 0.95),
    dots: Array.from({ length: DOTS }, (_, index) => quantile(sorted, (index + 0.5) / DOTS)),
  };
}

export function studyLine(line: Line, runs: number, firstSeed = 1) {
  const collector = new Collector(line);
  for (let seed = firstSeed; seed < firstSeed + runs; seed += 1) collector.add(simulate(line, seed));
  return collector.result();
}

// Levers: every single change worth trying, each a full rerun.

export type Change =
  | { kind: "capacity"; step: number }
  | { kind: "days"; step: number; open: OpenDays }
  | { kind: "alike" }
  | { kind: "even" };

export type Lever = {
  change: Change;
  spread: Spread;
  /** Days saved for the slow items and for the average item. Positive is sooner. */
  saved: number;
  savedMean: number;
  /** Half-width of the 95% interval on `saved`, from paired runs. */
  margin: number;
};

export const CAPACITY_STEP = 1.1;
const tenth = (value: number) => Math.max(0.1, Math.round(value * 10) / 10);

/** The same weekly amount spread over different open days. */
export function reopen(line: Line, index: number, open: OpenDays): Line {
  const step = line.steps[index];
  const capacity = line.unit === "week" ? step.capacity : tenth((step.capacity * openDaysPerWeek(step.open)) / openDaysPerWeek(open));
  return { ...line, steps: line.steps.map((other, at) => (at === index ? { ...other, open, capacity } : other)) };
}

/** Each week's arrivals spread evenly over the days the first step is open. */
function evenArrivals(line: Line): number[] {
  if (line.unit === "week") {
    const total = line.arrivals.reduce((sum, count) => sum + count, 0);
    return line.arrivals.map((_, week) => Math.round((total * (week + 1)) / line.arrivals.length) - Math.round((total * week) / line.arrivals.length));
  }
  const first = firstWeekday(line);
  const even = line.arrivals.map(() => 0);
  for (let monday = -first; monday < even.length; monday += 7) {
    const days = DAY_NAMES.map((_, weekday) => monday + weekday).filter((day) => day >= 0 && day < even.length);
    const open = days.filter((day) => isOpen(line.steps[0].open, day - monday));
    const targets = open.length ? open : days;
    const total = days.reduce((sum, day) => sum + line.arrivals[day], 0);
    for (const [at, day] of targets.entries()) even[day] = Math.round((total * (at + 1)) / targets.length) - Math.round((total * at) / targets.length);
  }
  return even;
}

export function applyChange(line: Line, change: Change): Line {
  if (change.kind === "alike") return { ...line, steps: line.steps.map((step) => ({ ...step, variation: Math.round(step.variation * 50) / 100 })) };
  if (change.kind === "even") return { ...line, arrivals: evenArrivals(line) };
  if (change.kind === "days") return reopen(line, change.step, change.open);
  return {
    ...line,
    steps: line.steps.map((step, index) => (index === change.step ? { ...step, capacity: tenth(step.capacity * CAPACITY_STEP) } : step)),
  };
}

/** A lever that leaves the draws alone can reuse them; one that changes them redraws from the same seed. */
const keepsDraw = (change: Change) => change.kind === "capacity" || change.kind === "days";

export function candidateChanges(line: Line): Change[] {
  const changes: Change[] = line.steps.map((_, step) => ({ kind: "capacity", step }));
  for (const [step, { open }] of line.steps.entries()) {
    if (openDaysPerWeek(open) > 3) continue;
    // One more day, same weekly amount: try each weekday and keep the best.
    let best: { open: OpenDays; p85: number } | null = null;
    for (let weekday = 0; weekday < 7; weekday += 1) {
      if (isOpen(open, weekday) || !isOpen(WEEKDAYS, weekday)) continue;
      const { p85 } = studyLine(reopen(line, step, open | (1 << weekday)), 6).spread;
      if (!best || p85 < best.p85) best = { open: open | (1 << weekday), p85 };
    }
    if (best) changes.push({ kind: "days", step, open: best.open });
  }
  if (line.steps.some((step) => step.variation > 0)) changes.push({ kind: "alike" });
  changes.push({ kind: "even" });
  return changes;
}

/** Rerun the line with one change on the same draws and measure what it saves. */
export function pullLever(line: Line, change: Change, baseline: { draw: Draw; times: Float64Array }[], firstSeed = 1): Lever {
  const changed = applyChange(line, change);
  const saved: number[] = [];
  let savedMean = 0;
  const all: Float64Array[] = [];
  const slowest = (times: Float64Array) => quantile(times.slice().sort(), SLOW);
  const mean = (times: Float64Array) => times.reduce((sum, time) => sum + time, 0) / Math.max(1, times.length);
  for (const [index, base] of baseline.entries()) {
    const times = timesThrough(simulate(changed, firstSeed + index, keepsDraw(change) ? base.draw : undefined));
    all.push(times);
    saved.push((slowest(base.times) ?? 0) - (slowest(times) ?? 0));
    savedMean += (mean(base.times) - mean(times)) / baseline.length;
  }
  const average = saved.reduce((sum, value) => sum + value, 0) / saved.length;
  const variance = saved.reduce((sum, value) => sum + (value - average) ** 2, 0) / Math.max(1, saved.length - 1);
  const pooled = new Float64Array(all.reduce((sum, times) => sum + times.length, 0));
  let at = 0;
  for (const times of all) {
    pooled.set(times, at);
    at += times.length;
  }
  return { change, spread: spreadOf(pooled), saved: average, savedMean, margin: 1.96 * Math.sqrt(variance / saved.length) };
}

export function baselineRuns(line: Line, runs: number, firstSeed = 1) {
  return Array.from({ length: runs }, (_, index) => {
    const drawn = draw(line, firstSeed + index);
    return { draw: drawn, times: timesThrough(simulate(line, firstSeed + index, drawn)) };
  });
}

export const rankLevers = (levers: Lever[]) => [...levers].sort((left, right) => right.saved - left.saved || right.savedMean - left.savedMean);

// The load curve: what happens to time through the line as one step gets busier.

export type LoadPoint = { load: number; capacity: number; p50: number; p85: number };
export const CURVE_LOADS = [0.3, 0.4, 0.5, 0.6, 0.68, 0.75, 0.81, 0.86, 0.9, 0.94, 0.97, 1, 1.04];

export function loadPoint(line: Line, step: number, load: number, runs: number): LoadPoint {
  const capacity = (line.steps[step].capacity * loads(line)[step]) / load;
  const steps = line.steps.map((other, index) => (index === step ? { ...other, capacity } : other));
  const { p50, p85 } = studyLine({ ...line, steps }, runs).spread;
  return { load, capacity, p50, p85 };
}

// The WIP trade: a line that never runs out of work, at different limits.

export type LimitPoint = { limit: number; perWeek: number; share: number; days: number };

/** Eight weeks of work for the slowest step, all waiting at the door. */
export function saturate(line: Line): Line {
  const weekly = Math.min(...line.steps.map((step, index) => (dailyRate(line, index) * openDaysPerWeek(step.open)) / step.visits));
  const count = Math.min(6000, Math.max(200, Math.round(weekly * 8)));
  return { ...line, unit: "day", start: null, arrivals: [count], wipLimit: null, steps: line.steps.map((step, index) => ({ ...step, capacity: dailyRate(line, index) })) };
}

export function limitPoint(saturated: Line, limit: number | null, runs: number): Omit<LimitPoint, "share"> {
  let perWeek = 0;
  let days = 0;
  for (let seed = 1; seed <= runs; seed += 1) {
    const run = simulate({ ...saturated, wipLimit: limit }, seed);
    let last = 0;
    let inside = 0;
    for (let item = 0; item < run.count; item += 1) {
      last = Math.max(last, run.done[item]);
      let started = run.done[item];
      for (let step = 0; step < saturated.steps.length; step += 1) {
        if (!Number.isNaN(run.begin[step][item])) {
          started = run.begin[step][item];
          break;
        }
      }
      inside += run.done[item] - started;
    }
    perWeek += (run.count * run.lump * 7) / last / runs;
    days += inside / run.count / runs;
  }
  return { limit: limit ?? Infinity, perWeek, days };
}

/** Limits worth drawing: from one item up to where more room stops helping. */
export function limitSweep(line: Line, runs: number): LimitPoint[] {
  const saturated = saturate(line);
  const free = limitPoint(saturated, null, runs);
  const points: LimitPoint[] = [];
  for (let limit = 1; points.length < 18 && limit <= saturated.arrivals[0]; limit = Math.max(limit + 1, Math.round(limit * 1.5))) {
    const point = limitPoint(saturated, limit, runs);
    points.push({ ...point, share: Math.min(1, point.perWeek / free.perWeek) });
    if (point.perWeek >= free.perWeek * 0.995) break;
  }
  return points;
}

/** The smallest limit that keeps 95% of the output. */
export const kneeOf = (points: LimitPoint[]) => points.find((point) => point.share >= 0.95) ?? points.at(-1)!;

// The forecast: when everything taken in by a given day will be out.

export type Forecast = {
  /** Chance that it is all done by the end of each day, from the first day it could be. */
  days: { day: number; chance: number }[];
  p50: number;
  p80: number;
  p95: number;
};

/** `extra` more items land on `period`, on top of what the line recorded. */
export function forecast(line: Line, period: number, extra: number, runs: number): Forecast {
  const arrivals = line.arrivals.slice(0, period + 1);
  arrivals[period] += extra;
  // Later work can't overtake at a first-come step, so it can be left out.
  const cut = { ...line, arrivals };
  const ends: number[] = [];
  for (let seed = 1; seed <= runs; seed += 1) {
    const { done } = simulate(cut, seed);
    let latest = 0;
    for (const time of done) latest = Math.max(latest, time);
    ends.push(latest);
  }
  ends.sort((left, right) => left - right);
  const first = Math.floor(ends[0]);
  const last = Math.floor(ends.at(-1)!);
  return {
    days: Array.from({ length: last - first + 1 }, (_, index) => ({ day: first + index, chance: ends.filter((end) => end < first + index + 1).length / runs })),
    p50: quantile(ends, 0.5),
    p80: quantile(ends, 0.8),
    p95: quantile(ends, 0.95),
  };
}

// Little's law, measured two independent ways on one run.

export function littlesLaw(run: Run) {
  const moments = [...run.arrive].map((time) => [time, 1]).concat([...run.done].map((time) => [time, -1]));
  moments.sort((left, right) => left[0] - right[0]);
  const from = moments[0]?.[0] ?? 0;
  const to = moments.at(-1)?.[0] ?? 0;
  let inside = 0;
  let area = 0;
  let last = from;
  for (const [time, change] of moments) {
    area += inside * (time - last);
    inside += change;
    last = time;
  }
  const days = Math.max(1e-9, to - from);
  const times = timesThrough(run);
  return {
    inLine: (area / days) * run.lump,
    perDay: (run.count / days) * run.lump,
    days: times.reduce((sum, time) => sum + time, 0) / Math.max(1, run.count),
  };
}
