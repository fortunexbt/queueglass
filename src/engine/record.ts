// From a tracker's rows to one record per step, and the test that keeps the inference honest:
// hide the later part of the record, infer the line from the rest, and see whether it knew
// when the hidden items would move.
import { type Inferred, type StepRecord, inferStep, lifetimes, replayStep, EFFORT, type Effort } from "./infer.ts";
import { stream } from "./random.ts";

/** One row per item: the day of each event in process order, or -1. The first is its arrival. */
export type Dated = { names: string[]; rows: Int32Array[]; first: number; end: number };

const quantile = (sorted: ArrayLike<number>, share: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0);
/** `first` counts from 1970-01-01, a Thursday. */
const weekdayOf = (day: number) => (((day + 3) % 7) + 7) % 7;

/**
 * The record of one step: everyone who reached it and when they left it. An item that went on
 * without this step's date skipped it. One that has simply been quiet for longer than nearly
 * anyone ever took is treated as never coming, not as still in the queue.
 */
export function stepRecord({ rows, first, end }: Dated, step: number): { record: StepRecord; visits: number } {
  const found: { reached: number; left: number }[] = [];
  let skipped = 0;
  const gaps: number[] = [];
  for (const row of rows) {
    if (row[0] < 0) continue;
    let reached = row[0];
    for (let before = 1; before < step; before += 1) reached = Math.max(reached, row[before]);
    if (row[step] >= 0) {
      const left = Math.max(reached, row[step]);
      gaps.push(left - reached);
      found.push({ reached, left });
    } else if (row.slice(step + 1).some((day) => day >= 0)) skipped += 1;
    // Still at an earlier step, as far as anyone can tell.
    else if (step > 1 && row[step - 1] < 0) continue;
    else found.push({ reached, left: -1 });
  }
  const longest = quantile(Float64Array.from(gaps).sort(), 0.98) + 14;
  const live = found.filter(({ reached, left }) => left >= 0 || end - reached <= longest);
  skipped += found.length - live.length;
  live.sort((a, b) => a.reached - b.reached);
  return {
    record: { reached: Int32Array.from(live, (item) => item.reached), left: Int32Array.from(live, (item) => item.left), end, firstWeekday: weekdayOf(first) },
    visits: live.length / Math.max(1, live.length + skipped),
  };
}

/** The same record as someone would have seen it on `day`. */
export function asOf(record: StepRecord, day: number): StepRecord {
  let count = 0;
  while (count < record.reached.length && record.reached[count] < day) count += 1;
  return { ...record, end: day, reached: record.reached.slice(0, count), left: record.left.slice(0, count).map((left) => (left >= day ? -1 : left)) };
}

/** Continuous ranked probability score of a sample: the distance, in days, from forecast to fact. */
export function crps(sample: ArrayLike<number>, fact: number) {
  const sorted = Float64Array.from(sample).sort();
  const count = sorted.length;
  let miss = 0;
  let spread = 0;
  for (let at = 0; at < count; at += 1) {
    miss += Math.abs(sorted[at] - fact);
    spread += sorted[at] * (2 * at - count + 1);
  }
  return miss / count - spread / (count * count);
}

export type Backtest = {
  /** Items scored: they reached the step after the cut and had time to leave it. */
  scored: number;
  cut: number;
  /**
   * Mean distance from forecast to fact in days, for the inferred line and for resampling the
   * past, which is what Monte Carlo forecasting tools do. The past is corrected for items still
   * open at the cut, so the rival is as good as it can be.
   */
  model: number;
  resample: number;
  /** Share of items that left inside the 80% range each one gave. */
  covered: number;
  coveredResample: number;
};

/**
 * Did the inferred line fail its own test? It did if reusing past times would have been clearly
 * better. The usual cause is a step without a fixed capacity: people are sent there when it
 * gets busy, or it shares them with work the record doesn't show.
 */
export const failed = ({ model, resample }: Backtest) => model > resample * 1.25 && model - resample > 0.5;

/** Replays per draw, so that a forecast isn't blurred by having too few samples. */
const REPLAYS = 5;

/** Forecasts for items that reach the step after `cut`, made only from what was known at `cut`. */
export function scoreForecast(record: StepRecord, cut: number, inferred: Inferred, seed = 1): Backtest | null {
  const known = asOf(record, cut);
  if (known.left.reduce((count, left) => count + (left >= 0 ? 1 : 0), 0) < 20) return null;
  const history = lifetimes(known, known.left, 100);
  const horizon = record.end - quantile(history, 0.95) - 1;
  const scored: number[] = [];
  for (let item = 0; item < record.reached.length; item += 1) if (record.reached[item] >= cut && record.reached[item] < horizon && record.left[item] >= 0) scored.push(item);
  if (scored.length < 20) return null;

  // The step runs on from the real arrivals, which a planner would know on the day. The end is
  // moved out of reach so that no forecast is cut short.
  const random = stream(seed, 707);
  const open: StepRecord = { ...record, end: record.end + 4000 };
  const draws = inferred.draws.flatMap((traits) => Array.from({ length: REPLAYS }, () => replayStep(open, inferred.open, traits, random)));
  let [model, resample, covered, coveredResample] = [0, 0, 0, 0];
  const low = quantile(history, 0.1);
  const high = quantile(history, 0.9);
  for (const item of scored) {
    const fact = record.left[item] - record.reached[item];
    const sample = Float64Array.from(draws, (draw) => draw[item] - record.reached[item]).sort();
    model += crps(sample, fact);
    resample += crps(history, fact);
    if (fact >= quantile(sample, 0.1) && fact <= quantile(sample, 0.9)) covered += 1;
    if (fact >= low && fact <= high) coveredResample += 1;
  }
  const n = scored.length;
  return { scored: n, cut, model: model / n, resample: resample / n, covered: covered / n, coveredResample: coveredResample / n };
}

/** Infer from the first part of the record and score the rest. */
export function* backtest(record: StepRecord, seed: number, share = 0.6, effort: Effort = EFFORT): Generator<number, Backtest | null> {
  const cut = record.reached[Math.floor(record.reached.length * share)];
  const known = asOf(record, cut);
  if (known.reached.length < 40) return null;
  const inferred = yield* inferStep(known, seed, effort);
  return scoreForecast(record, cut, inferred, seed);
}
