// Everything the page shows about a line, in the order it is worth having. The worker runs
// this in slices for the line on screen; the build runs it once for the example, so the page
// arrives with its answers already in it.
import { type Belief, possible } from "./belief.ts";
import { type Line } from "./line.ts";
import { type Forecast, type Lever, type LimitPoint, type LoadPoint, type Study, CURVE_LOADS, Collector, baselineRuns, candidateChanges, forecast, limitSweep, loadPoint, pullLever, worthOf } from "./study.ts";
import { simulate } from "./simulate.ts";
import { verdict } from "./words.ts";

export type Curve = { step: number; points: LoadPoint[] };
export type Answers = {
  study: Study;
  /** While dragging: the unchanged line on the same few runs, so the difference isn't luck. */
  against?: Study | null;
  levers: Lever[];
  curve: Curve;
  limits: LimitPoint[];
  forecast: { period: number; batch: number; result: Forecast };
};
export const RUNS = { glance: 8, study: 160, levers: 40, curve: 14, limits: 5, forecast: 160 } as const;

/** The most items ever in the line at once is the day worth opening on. */
export function busiestDay(counts: Uint32Array) {
  let busiest = 0;
  for (const [day, count] of counts.entries()) if (count > counts[busiest]) busiest = day;
  return busiest;
}

/** Yields a piece at a time so a worker can drop out when the line changes. */
export function* answer(line: Line, belief: Belief | null, curveStep: number | null): Generator<Partial<Answers> | null> {
  const collector = new Collector(line);
  for (let seed = 1; seed <= RUNS.study; seed += 1) {
    collector.add(simulate(possible(line, belief, seed), seed));
    if (seed % 4 === 0) yield null;
  }
  const study = collector.result();
  yield { study, against: null };
  const baseline = baselineRuns(line, RUNS.levers, belief);
  yield null;
  const worth = worthOf(study.spread.p85);
  const levers: Lever[] = [];
  for (const change of candidateChanges(line, belief)) {
    levers.push(pullLever(change, baseline, worth));
    yield null;
  }
  yield { levers };
  const step = curveStep ?? verdict(line, study, levers).step;
  yield* curve(line, belief, step);
  yield { limits: limitSweep(line, RUNS.limits) };
}

export function* curve(line: Line, belief: Belief | null, step: number): Generator<Partial<Answers> | null> {
  const points: LoadPoint[] = [];
  for (const load of CURVE_LOADS) {
    points.push(loadPoint(line, step, load, RUNS.curve, belief));
    yield null;
  }
  yield { curve: { step, points } };
}

export function allAnswers(line: Line, belief: Belief | null, period: number): Answers {
  let answers: Partial<Answers> = {};
  for (const part of answer(line, belief, null)) answers = { ...answers, ...part };
  return { ...answers, forecast: { period, batch: 1, result: forecast(line, period, 1, RUNS.forecast, belief) } } as Answers;
}
