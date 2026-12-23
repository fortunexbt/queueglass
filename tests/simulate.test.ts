import assert from "node:assert/strict";
import test from "node:test";

import { EVERY_DAY, WEEKDAYS, calendar } from "../src/engine/calendar.ts";
import { type LineInput, normalizeLine } from "../src/engine/line.ts";
import { jobSizes, stream } from "../src/engine/random.ts";
import { ITEM_BUDGET, draw, simulate, simulateLimited, simulateOpen } from "../src/engine/simulate.ts";

const make = (input: LineInput) => {
  const line = normalizeLine(input);
  assert.ok(line);
  return line;
};
const THURSDAY = 1 << 3;
const burst = [3, 3, 9, 9, 9, 9, 3, 3, 3, 3, 0, 0, 3, 3, 3, 3, 3, 3, 3, 3];
const messy = {
  steps: [
    { name: "Review", capacity: 9, hands: 3, open: WEEKDAYS },
    { name: "Test", capacity: 6, visits: 0.7, open: WEEKDAYS, away: 1.5, awaySpread: 0.9 },
    { name: "Release", capacity: 20, hands: 2, open: THURSDAY },
  ],
  arrivals: burst,
  start: "2026-03-04",
};

test("job sizes have mean 1 and the spread asked for", () => {
  for (const cv of [0, 0.4, 1, 1.6]) {
    const sizes = jobSizes(stream(7, cv * 10), cv, 200_000);
    const mean = sizes.reduce((sum, size) => sum + size, 0) / sizes.length;
    const deviation = Math.sqrt(sizes.reduce((sum, size) => sum + (size - mean) ** 2, 0) / sizes.length);
    assert.ok(Math.abs(mean - 1) < 0.015, `mean ${mean} at ${cv}`);
    assert.ok(Math.abs(deviation - cv) < 0.03, `spread ${deviation} at ${cv}`);
  }
});

test("open time and its inverse agree, across weekends and odd weeks", () => {
  for (const [days, first] of [[WEEKDAYS, 0], [THURSDAY, 2], [0b1010001, 5], [EVERY_DAY, 3]]) {
    const { openTime, closingTime, nextOpen } = calendar(days, first);
    for (let time = 0; time < 40; time += 0.37) {
      const open = nextOpen(time);
      assert.ok(open >= time && open < time + 7);
      assert.ok(Math.abs(openTime(open) - openTime(time)) < 1e-9, "nothing opens before nextOpen");
      const later = closingTime(openTime(open) + 0.25);
      assert.ok(Math.abs(openTime(later) - openTime(open) - 0.25) < 1e-9);
    }
  }
  // Friday noon plus one open day is Monday noon.
  assert.equal(calendar(WEEKDAYS, 0).closingTime(calendar(WEEKDAYS, 0).openTime(4.5) + 1), 7.5);
});

test("the same line and seed give the same run", () => {
  const line = make(messy);
  assert.deepEqual(simulate(line, 5), simulate(line, 5));
  assert.notDeepEqual(simulate(line, 5).done, simulate(line, 6).done);
});

test("two separate simulators agree to the last digit when the limit never binds", () => {
  const line = make(messy);
  for (let seed = 1; seed <= 20; seed += 1) {
    const drawn = draw(line, seed);
    const open = simulateOpen(line, drawn);
    const limited = simulateLimited(line, drawn, 1e6);
    for (const key of ["enter", "ready", "begin", "finish", "leave"] as const) {
      for (const step of line.steps.keys()) {
        for (let item = 0; item < open.count; item += 1) {
          const [left, right] = [open[key][step][item], limited[key][step][item]];
          assert.ok(Object.is(left, right) || Math.abs(left - right) < 1e-9, `${key} ${step} ${item}: ${left} ${right}`);
        }
      }
    }
  }
});

test("every item finishes, in order through its own steps, and only work on open days", () => {
  for (const wipLimit of [null, 1, 4]) {
    const line = make({ ...messy, wipLimit });
    const run = simulate(line, 3);
    assert.equal(run.count, burst.reduce((sum, count) => sum + count, 0));
    const week = calendar(THURSDAY, 2);
    for (let item = 0; item < run.count; item += 1) {
      let at = run.arrive[item];
      for (const step of line.steps.keys()) {
        if (Number.isNaN(run.enter[step][item])) continue;
        assert.ok(run.enter[step][item] >= at - 1e-9);
        assert.ok(run.ready[step][item] >= run.enter[step][item]);
        assert.ok(run.begin[step][item] >= run.ready[step][item]);
        assert.ok(run.finish[step][item] >= run.begin[step][item]);
        assert.ok(run.leave[step][item] >= run.finish[step][item]);
        at = run.leave[step][item];
      }
      assert.ok(Math.abs(run.done[item] - at) < 1e-9);
      const begin = run.begin[2][item];
      if (!Number.isNaN(begin)) assert.equal(week.nextOpen(begin), begin, "Release starts work only on a Thursday");
    }
  }
});

test("no step ever holds more than its limit", () => {
  const line = make({ ...messy, wipLimit: 3 });
  const run = simulate(line, 9);
  for (const step of [1, 2]) {
    const moments: [number, number][] = [];
    for (let item = 0; item < run.count; item += 1) {
      if (!Number.isNaN(run.enter[step][item])) moments.push([run.enter[step][item], 1], [run.leave[step][item], -1]);
    }
    moments.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
    let present = 0;
    for (const [, change] of moments) assert.ok((present += change) <= 3);
  }
  assert.ok(run.leave[0].some((time, item) => time > run.finish[0][item] + 1e-9), "the limit holds some finished work back");
});

test("fixed job sizes on one hand can be worked out by hand", () => {
  const line = make({ steps: [{ name: "A", capacity: 2, variation: 0 }, { name: "B", capacity: 1, variation: 0 }], arrivals: [3] });
  const run = simulate(line, 1);
  const first = run.arrive[0];
  // Half a day each at A; B takes a day each and never catches up.
  assert.ok(Math.abs(run.done[0] - (first + 1.5)) < 1e-9);
  assert.ok(Math.abs(run.done[1] - (first + 2.5)) < 1e-9);
  assert.ok(Math.abs(run.done[2] - (first + 3.5)) < 1e-9);
});

test("a very busy line is simulated in lumps that keep its totals and its load", () => {
  const line = make({ steps: [{ name: "A", capacity: 60_000 }, { name: "B", capacity: 50_000 }], arrivals: new Array(20).fill(40_000) });
  const run = simulate(line, 1);
  assert.ok(run.count <= ITEM_BUDGET);
  assert.ok(Math.abs(run.count * run.lump - 800_000) <= run.lump);
  assert.ok(run.done.reduce((latest, time) => Math.max(latest, time), 0) < 20.5, "80% busy lines keep up");
});

test("lines are clamped to what the engine accepts", () => {
  const two = [{ capacity: 3 }, { capacity: 3 }];
  assert.equal(normalizeLine({ steps: [], arrivals: [1] }), null);
  assert.equal(normalizeLine({ steps: two, arrivals: [] }), null);
  assert.equal(normalizeLine({ steps: two, arrivals: ["x"] }), null);
  assert.equal(normalizeLine({ steps: [{ capacity: "" }, { capacity: 3 }], arrivals: [1] }), null);
  const line = make({ steps: [{ name: "  ", capacity: 0, open: 0 }, { name: "Review".repeat(10), capacity: 2.75, visits: 4, hands: 0 }, ...Array(9).fill({ capacity: 1 })], wipLimit: "", arrivals: [-4, "7"] });
  assert.equal(line.steps.length, 8);
  assert.deepEqual(line.steps[0], { name: "Step 1", capacity: 0.1, hands: 1, visits: 1, open: EVERY_DAY, variation: 1, away: 0, awaySpread: 0 });
  assert.deepEqual(line.steps[1], { name: "Review".repeat(4), capacity: 2.7, hands: 1, visits: 1, open: EVERY_DAY, variation: 1, away: 0, awaySpread: 0 });
  assert.equal(line.wipLimit, null);
  assert.deepEqual(line.arrivals, [0, 7]);
});
