import assert from "node:assert/strict";
import test from "node:test";

import { closedFormChecks } from "../src/engine/checks.ts";
import { erlangC, limitedThroughput, meanWait, meanWaitGeneral } from "../src/engine/theory.ts";

test("the formulas match their textbook values", () => {
  assert.equal(erlangC(0.8, 1).toFixed(6), "0.800000");
  assert.ok(Math.abs(meanWait(8, 10, 1) - 0.4) < 1e-12);
  // Erlang C for 2.4 erlangs on 3 servers: 0.64719.
  assert.ok(Math.abs(erlangC(2.4, 3) - 0.647191) < 1e-5);
  // Fixed-size jobs wait exactly half as long as exponential ones.
  assert.ok(Math.abs(meanWaitGeneral(8, 10, 0) * 2 - meanWaitGeneral(8, 10, 1)) < 1e-12);
  // Two equal steps with room for one: the known 2/3.
  assert.ok(Math.abs(limitedThroughput(1, 1, 1) - 2 / 3) < 1e-12);
});

for (const check of closedFormChecks(80)) {
  test(`simulated against exact: ${check.name}`, () => {
    const error = Math.abs(check.simulated - check.exact);
    assert.ok(check.margin / check.exact < 0.05, `the interval is too wide to mean anything: ±${check.margin}`);
    // 95% intervals miss one time in twenty by design, so allow twice the half-width.
    assert.ok(error <= 2 * check.margin, `${check.simulated.toFixed(4)} ± ${check.margin.toFixed(4)} against ${check.exact.toFixed(4)}`);
  });
}
