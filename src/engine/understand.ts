// From dates to a line: infer every step, keep the doubts, and mark the inference against the
// part of the record it was not shown.
import { formatDay } from "./arrivals.ts";
import { type Belief } from "./belief.ts";
import { type Inferred, type Traits, EFFORT, type Effort, inferStep, rangeOf } from "./infer.ts";
import { type Line, MAX_PERIODS, normalizeLine } from "./line.ts";
import { type Backtest, type Dated, backtest, stepRecord } from "./record.ts";

export type Understood = { line: Line; belief: Belief; report: Report };
export type Report = {
  /** Per step, or null when the record is too short to hide part of it. */
  backtests: (Backtest | null)[];
  /** How far the record lies outside what the draws produce, per step, in standard deviations. */
  misfits: number[];
  items: number;
  sims: number;
};
export type Progress = { step: number; steps: number; share: number; checking: boolean };

/** Enough items to say anything about a step. */
export const FEWEST = 40;

/** Nearest the middle first: the glass shows the first draw, so it should be a typical one. */
function centred(draws: Traits[]) {
  const far = (draw: Traits) => KEYS.reduce((sum, key) => {
    const { low, middle, high } = rangeOf(draws, key);
    return sum + ((draw[key] - middle) / (high - low || 1)) ** 2;
  }, 0);
  const best = draws.reduce((near, draw) => (far(draw) < far(near) ? draw : near), draws[0]);
  return [best, ...draws.filter((draw) => draw !== best)];
}
const KEYS = ["capacity", "hands", "variation", "away"] as const;

const middleOf = (draws: Traits[]): Traits => {
  const middle = (key: Exclude<keyof Traits, "shape">) => rangeOf(draws, key).middle;
  return { capacity: middle("capacity"), hands: middle("hands"), variation: middle("variation"), away: middle("away"), awaySpread: middle("awaySpread") };
};

/** Fewer simulations for bigger records, which say more per simulation. */
const effortFor = (items: number, effort: Effort): Effort => {
  const scale = Math.min(1, Math.max(0.5, 2500 / items));
  return { ...effort, pilot: Math.round(effort.pilot * scale), perRound: Math.round(effort.perRound * scale) };
};

export function* understand(dated: Dated, seed = 1, effort = EFFORT): Generator<Progress, Understood | { error: string }> {
  const steps = dated.names.length - 1;
  const records = Array.from({ length: steps }, (_, step) => stepRecord(dated, step + 1));
  const thin = records.findIndex(({ record }) => record.left.reduce((count, day) => count + (day >= 0 ? 1 : 0), 0) < FEWEST);
  if (thin >= 0) return { error: `${dated.names[thin + 1]} has fewer than ${FEWEST} dates, which is too few to infer a step from.` };
  if (dated.end > MAX_PERIODS) return { error: `Those dates span ${dated.end} days. The limit is ${MAX_PERIODS}.` };

  const inferred: Inferred[] = [];
  const parts = steps * 2;
  for (const [step, { record }] of records.entries()) {
    const work = inferStep(record, seed + step, effortFor(record.reached.length, effort));
    for (;;) {
      const { done, value } = work.next();
      if (done) {
        inferred.push({ ...value, draws: centred(value.draws) });
        break;
      }
      yield { step, steps, share: (step + value) / parts, checking: false };
    }
  }
  const bases = inferred.map(({ draws }) => middleOf(draws));
  const arrivals = new Array<number>(dated.end).fill(0);
  for (const row of dated.rows) arrivals[row[0]] += 1;
  while (arrivals.at(-1) === 0) arrivals.pop();
  const line = normalizeLine({
    steps: inferred.map(({ open }, step) => ({ ...bases[step], name: dated.names[step + 1], open, visits: records[step].visits })),
    arrivals,
    unit: "day",
    start: formatDay(dated.first),
  });
  if (!line) return { error: "Those dates don't describe a line that can run." };

  const backtests: (Backtest | null)[] = [];
  for (const [step, { record }] of records.entries()) {
    const work = backtest(record, seed + 100 + step, 0.6, effortFor(record.reached.length, effort));
    for (;;) {
      const { done, value } = work.next();
      if (done) {
        backtests.push(value);
        break;
      }
      yield { step, steps, share: (steps + step + value) / parts, checking: true };
    }
  }
  return {
    line,
    // What the line shows is rounded, so changes are measured from the shown numbers.
    belief: { steps: line.steps.map(({ capacity, hands, variation, away, awaySpread }, step) => ({ draws: inferred[step].draws, base: { capacity, hands, variation, away, awaySpread } })) },
    report: {
      backtests,
      misfits: inferred.map(({ misfit }) => misfit),
      items: dated.rows.length,
      sims: inferred.reduce((sum, { sims }) => sum + sims, 0),
    },
  };
}
