import assert from "node:assert/strict";
import test from "node:test";

import { WEEKDAYS } from "../src/engine/calendar.ts";
import { poissonDays } from "../src/engine/checks.ts";
import { type StepRecord, type Traits, finish, inferOpenDays, inferStep, lifetimes, rangeOf, replayStep } from "../src/engine/infer.ts";
import { asOf, backtest, crps, failed, stepRecord } from "../src/engine/record.ts";
import { normalizeLine } from "../src/engine/line.ts";
import { stream } from "../src/engine/random.ts";
import { simulate } from "../src/engine/simulate.ts";

const arrivals = (perDay: number, days: number, seed: number) => poissonDays(perDay, days, seed).map((count, day) => (day % 7 < 5 ? count : 0));
function recordOf(counts: number[], open: number, truth: Traits, seed: number): StepRecord {
  const reached = Int32Array.from(counts.flatMap((count, day) => Array<number>(count).fill(day)));
  const record: StepRecord = { reached, left: new Int32Array(0), end: counts.length, firstWeekday: 0 };
  record.left = replayStep(record, open, truth, stream(seed, 1));
  return record;
}
const mean = (values: ArrayLike<number>) => Array.from(values).reduce((sum, value) => sum + value, 0) / values.length;

test("the replay used for inference and the simulator are the same queue", () => {
  const counts = arrivals(8, 280, 3);
  const line = normalizeLine({ steps: [{ capacity: 9, hands: 3, variation: 0.8, open: WEEKDAYS, away: 2, awaySpread: 0.6 }], arrivals: counts });
  assert.ok(line);
  const record = { ...recordOf(counts, WEEKDAYS, line.steps[0], 1), end: 4000 };
  const replayed: number[] = [];
  const simulated: number[] = [];
  for (let seed = 1; seed <= 40; seed += 1) {
    const left = replayStep(record, WEEKDAYS, line.steps[0], stream(seed, 2));
    replayed.push(mean(Float64Array.from(left, (day, item) => day - record.reached[item])));
    const run = simulate(line, seed);
    simulated.push(mean(run.done.map((time, item) => Math.floor(time) - Math.floor(run.arrive[item]))));
  }
  assert.ok(Math.abs(mean(replayed) - mean(simulated)) / mean(simulated) < 0.06, `${mean(replayed)} against ${mean(simulated)}`);
});

test("a busy step's capacity comes back from two dates per item", () => {
  const truths: [number, number, Traits][] = [
    [7, WEEKDAYS, { capacity: 8.4, hands: 3, variation: 0.8, away: 2, awaySpread: 0.6 }],
    [5, 8, { capacity: 29, hands: 2, variation: 0.5, away: 1, awaySpread: 0.5 }],
  ];
  for (const [index, [perDay, open, truth]] of truths.entries()) {
    const { draws, open: found } = finish(inferStep(recordOf(arrivals(perDay, 210, index + 11), open, truth, index + 5), 1));
    assert.equal(found, open, "the working days");
    const { low, middle, high } = rangeOf(draws, "capacity");
    assert.ok(low <= truth.capacity && high >= truth.capacity, `${truth.capacity} outside ${low} to ${high}`);
    assert.ok(Math.abs(middle / truth.capacity - 1) < 0.25, `${middle} for ${truth.capacity}`);
  }
});

test("an idle step is not mistaken for a full one", () => {
  // Everything here is somebody else's delay: capacity is ten times what arrives.
  const record = recordOf(arrivals(6, 210, 21), WEEKDAYS, { capacity: 60, hands: 20, variation: 0.5, away: 12, awaySpread: 0.7 }, 9);
  const { draws } = finish(inferStep(record, 2));
  assert.ok(rangeOf(draws, "capacity").middle > 12, "twice what arrives, at least");
  const away = rangeOf(draws, "away");
  assert.ok(away.low < 12 && away.high > 9, `${away.low} to ${away.high}`);
});

test("working days ignore the odd weekend closing", () => {
  const left = Int32Array.from({ length: 200 }, (_, index) => (index === 50 ? 5 : (index % 20) * 7 + 3));
  assert.equal(inferOpenDays({ reached: new Int32Array(200), left, end: 150, firstWeekday: 0 }), 0b0001000);
});

test("items still open pull the lifetimes up, as they should", () => {
  const record: StepRecord = { reached: Int32Array.from({ length: 100 }, () => 0), left: Int32Array.from({ length: 100 }, (_, item) => (item < 50 ? 4 : -1)), end: 30, firstWeekday: 0 };
  // Half are gone after 4 days and nothing is known of the rest, so no percentile past half is below 4.
  const naive = record.left.filter((day) => day >= 0).length;
  assert.equal(naive, 50);
  // Reached on day 0 and still open on day 30: half the items outlast every closed one.
  const early: StepRecord = { ...record, reached: Int32Array.from([0, 0, 0, 20]), left: Int32Array.from([2, 10, 25, -1]) };
  assert.deepEqual([...lifetimes(early, early.left, 4)], [2, 10, 25, 25]);
  const censored: StepRecord = { ...record, reached: Int32Array.from([0, 0, 25, 25]), left: Int32Array.from([2, 10, -1, -1]) };
  assert.deepEqual([...lifetimes(censored, censored.left, 4)], [2, 10, 10, 10]);
});

test("a step's record skips what skipped it and keeps what is still there", () => {
  const rows = [
    [0, 2, 5],
    [1, -1, 6],
    [2, 4, -1],
    [3, -1, -1],
  ].map((row) => Int32Array.from(row));
  const dated = { names: ["In", "Check", "Out"], rows, first: 4, end: 9 };
  const check = stepRecord(dated, 1);
  assert.deepEqual([...check.record.reached], [0, 2, 3]);
  assert.deepEqual([...check.record.left], [2, 4, -1]);
  assert.equal(check.visits, 0.75);
  assert.equal(check.record.firstWeekday, 0, "day 4 after 1 January 1970 is a Monday");
  const out = stepRecord(dated, 2);
  assert.deepEqual([...out.record.reached], [1, 2, 4]);
  assert.deepEqual([...asOf(out.record, 5).left], [-1, -1, -1], "on day 5 nobody knew yet");
});

test("the forecast score is the distance when a forecast is certain", () => {
  assert.equal(crps([3, 3, 3], 5), 2);
  assert.ok(crps([4, 5, 6], 5) < crps([1, 5, 9], 5), "a tighter forecast that holds scores better");
});

test("the hidden-end test passes a steady line and fails one that hires when busy", () => {
  const steady = recordOf(arrivals(7, 260, 31), WEEKDAYS, { capacity: 8, hands: 3, variation: 0.7, away: 1, awaySpread: 0.5 }, 3);
  const passed = finish(backtest(steady, 1));
  assert.ok(passed && !failed(passed), JSON.stringify(passed));
  // Overloaded at first, then three times the work arrives and is done twice as fast.
  const counts = [...arrivals(4, 200, 41), ...arrivals(16, 160, 42)];
  const strained = recordOf(counts.slice(0, 200), WEEKDAYS, { capacity: 4, hands: 1, variation: 1.2, away: 0.2, awaySpread: 0.4 }, 4);
  const random = stream(5, 5);
  const reached = Int32Array.from(counts.flatMap((count, day) => Array<number>(count).fill(day)));
  const left = Int32Array.from(reached, (day, item) => (item < strained.left.length ? (strained.left[item] < 0 ? 201 : strained.left[item]) : day + 1 + Math.floor(random() * 2)));
  const test = finish(backtest({ reached, left: left.map((day) => (day >= 360 ? -1 : day)), end: 360, firstWeekday: 0 }, 1, strained.reached.length / reached.length));
  assert.ok(test && failed(test), JSON.stringify(test));
});
