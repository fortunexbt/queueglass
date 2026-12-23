import assert from "node:assert/strict";
import test from "node:test";

import { poissonDays } from "../src/engine/checks.ts";
import { type LineInput, normalizeLine } from "../src/engine/line.ts";
import { draw, simulate } from "../src/engine/simulate.ts";
import { applyChange, baselineRuns, candidateChanges, forecast, kneeOf, limitSweep, littlesLaw, loadPoint, loads, pullLever, rankLevers, studyLine, timesThrough, worthOf } from "../src/engine/study.ts";
import { changeText, days, moment, openDaysText, verdict } from "../src/engine/words.ts";

const make = (input: LineInput) => {
  const line = normalizeLine(input);
  assert.ok(line);
  return line;
};
/** An accounts office: everything is fast except the last step, which only runs on Thursdays. */
const office = (() => {
  const counts = poissonDays(26, 365, 7).map((count, day) => (day % 7 < 5 ? count : 0));
  return make({
    steps: [
      { name: "Goods receipt", capacity: 46, visits: 0.92, open: 31 },
      { name: "Invoice receipt", capacity: 50, visits: 0.84, open: 31 },
      { name: "Invoice clearing", capacity: 143, visits: 0.72, open: 8 },
    ],
    arrivals: counts,
    start: "2018-01-01",
  });
})();
const total = office.arrivals.reduce((sum, count) => sum + count, 0);
const answer = (line: ReturnType<typeof make>, runs = 24) => {
  const baseline = baselineRuns(line, runs);
  const study = studyLine(line, runs);
  const levers = candidateChanges(line).map((change) => pullLever(change, baseline, worthOf(study.spread.p85)));
  return { study, levers, words: verdict(line, study, levers) };
};
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const variance = (values: number[]) => mean(values.map((value) => (value - mean(values)) ** 2));

test("a step that runs one day a week is named for its day, not its capacity", () => {
  const { study, levers, words } = answer(office);
  assert.equal(words.title, "Invoice clearing only runs on Thursdays, so everything waits for it.");
  assert.equal(words.step, 2);
  assert.ok(study.steps[2].closed > study.steps[2].days * 0.8);
  const best = rankLevers(levers)[0];
  assert.equal(best.change.kind, "days");
  // One more day a week, not all five: the longest gap between days falls from 7 to 5.
  assert.ok(best.saved > 1.5 && best.helped > best.runs * 0.9, `${best.saved} saved in ${best.helped} of ${best.runs}`);
  assert.ok(Math.abs(best.saved - (study.spread.p85 - best.spread.p85)) < 0.3, "the saving is the gap between the two lines");
  for (const lever of levers) if (lever.change.kind === "capacity") assert.ok(lever.saved < 0.1);
});

test("common random numbers make a small improvement visible", () => {
  const line = make({ steps: [{ capacity: 10 }, { capacity: 12 }], arrivals: poissonDays(8, 200, 1) });
  const faster = applyChange(line, { kind: "capacity", step: 0 });
  const paired: number[] = [];
  const unpaired: number[] = [];
  for (let seed = 1; seed <= 40; seed += 1) {
    const average = (times: Float64Array) => mean([...times]);
    const drawn = draw(line, seed);
    const before = average(timesThrough(simulate(line, seed, drawn)));
    paired.push(before - average(timesThrough(simulate(faster, seed, drawn))));
    unpaired.push(before - average(timesThrough(simulate(faster, seed + 1000))));
  }
  assert.ok(paired.every((saved) => saved > 0), "more capacity never slows the same draws down");
  assert.ok(variance(unpaired) > 4 * variance(paired), `${variance(unpaired)} against ${variance(paired)}`);
});

test("levers change only what they say", () => {
  const line = office;
  const spread = applyChange(line, { kind: "days", step: 2, open: 0b0011000 });
  assert.equal(loads(spread)[2].toFixed(3), loads(line)[2].toFixed(3), "the weekly amount is unchanged");
  const even = applyChange(line, { kind: "even" });
  assert.equal(even.arrivals.reduce((sum, count) => sum + count, 0), total);
  for (let monday = 0; monday + 7 <= 364; monday += 7) {
    const total = (values: number[]) => values.slice(monday, monday + 7).reduce((sum, count) => sum + count, 0);
    assert.equal(total(even.arrivals), total(line.arrivals), "each week keeps its own total");
  }
  assert.equal(applyChange(line, { kind: "alike" }).steps[1].variation, 0.5);
  assert.match(changeText(line, { kind: "capacity", step: 0 }), /Goods receipt 10% more capacity/);
  const waiting = { ...line, steps: line.steps.map((step) => ({ ...step, away: 10, shape: [5, 10, 20] })) };
  const [shorter] = applyChange(waiting, { kind: "away", step: 0 }).steps;
  assert.deepEqual([shorter.away, ...shorter.shape!], [9, 4.5, 9, 18], "an inferred wait shrinks as a whole");
});

test("time through the line climbs as a step fills up", () => {
  const line = make({ steps: [{ capacity: 10 }, { capacity: 30 }], arrivals: poissonDays(8, 400, 2) });
  const points = [0.4, 0.6, 0.8, 0.9, 0.97].map((load) => loadPoint(line, 0, load, 12));
  for (const [index, point] of points.entries()) if (index) assert.ok(point.p85 > points[index - 1].p85);
  assert.ok(points[4].p85 - points[3].p85 > points[1].p85 - points[0].p85, "and it climbs faster at the end");
});

test("a WIP limit trades output for speed", () => {
  const line = make({ steps: [{ capacity: 10 }, { capacity: 10 }, { capacity: 10 }], arrivals: [5] });
  const points = limitSweep(line, 6);
  assert.equal(points[0].limit, 1);
  assert.ok(points[0].share < 0.75);
  assert.ok(points.at(-1)!.share > 0.95);
  assert.ok(points.at(-1)!.days > points[0].days * 2);
  assert.ok(kneeOf(points).share >= 0.95);
});

test("the forecast covers what it claims to", () => {
  const period = 303;
  const { p80, days: chances } = forecast(office, period, 1, 160);
  // The same extra item on the same day, on luck the forecast never saw.
  const loaded = { ...office, arrivals: office.arrivals.map((count, day) => count + (day === period ? 1 : 0)) };
  const item = loaded.arrivals.slice(0, period + 1).reduce((sum, count) => sum + count, 0) - 1;
  const truth = Array.from({ length: 300 }, (_, index) => simulate(loaded, 5000 + index).done[item]);
  const covered = truth.filter((time) => time <= p80).length / truth.length;
  assert.ok(covered > 0.7 && covered < 0.9, `80% forecast covered ${covered}`);
  assert.equal(chances.at(-1)!.chance, 1);
  assert.ok(chances.every(({ chance }, index) => !index || chance >= chances[index - 1].chance));
  assert.ok(forecast(office, period, 400, 30).p80 > p80 + 6, "400 items take more than one Thursday");
});

test("Little's law holds on a run, measured two ways", () => {
  const { inLine, perDay, days: through } = littlesLaw(simulate(office, 1));
  assert.ok(Math.abs(inLine - perDay * through) / inLine < 1e-9);
});

test("the verdict says when a line is swamped, stuck or fine", () => {
  const arrivals = poissonDays(4, 120, 5);
  const names = (...rates: number[]) => rates.map((capacity, index) => ({ name: ["Review", "Merge"][index], capacity }));
  const swamped = answer(make({ steps: names(12, 3), arrivals }), 10).words;
  assert.equal(swamped.title, "Merge gets more work than it can finish.");
  assert.match(swamped.detail, /asked for \d(\.\d)? a day and finishes 3/);
  const stuck = answer(make({ steps: names(12, 4.6), arrivals }), 24).words;
  assert.equal(stuck.title, "Merge is where work gets stuck.");
  const fine = answer(make({ steps: names(90, 90), arrivals }), 10).words;
  assert.equal(fine.title, "Nothing is stuck.");
  assert.equal(fine.lever, null);
});

test("times and dates read like a person wrote them", () => {
  assert.equal(days(0.02), "almost no time");
  assert.equal(days(1.04), "1 day");
  assert.equal(days(2.46), "2.5 days");
  assert.equal(days(12.4), "12 days");
  assert.equal(openDaysText(0b0011000), "Thursdays and Fridays");
  assert.equal(moment({ start: "2018-01-01" }, 303.9), "Wed 31 Oct 2018");
  assert.equal(moment({ start: null }, 6.2), "day 7");
});
