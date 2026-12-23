import assert from "node:assert/strict";
import test from "node:test";

import { busyDay, parseArrivals, parseDay, parseTable } from "../src/engine/arrivals.ts";
import { normalizeLine } from "../src/engine/line.ts";
import { type Belief, possible } from "../src/engine/belief.ts";
import { simulate } from "../src/engine/simulate.ts";
import { decodeBelief, decodeLine, encodeLine } from "../src/engine/share.ts";

const parsed = (text: string, unit: "day" | "week" = "day") => {
  const result = parseArrivals(text, unit);
  if ("error" in result) assert.fail(result.error);
  return result;
};
const failure = (text: string, unit: "day" | "week" = "day") => {
  const result = parseArrivals(text, unit);
  return "error" in result ? result.error : "";
};

test("dates parse from every tracker's format, and nonsense does not", () => {
  const day = parseDay("2026-03-02");
  for (const text of ["2026-03-02T23:59:00Z", "02/Mar/26 9:15 AM", "2 Mar 2026", "Mar 2, 2026, 9:15 AM", "Mon Mar 02 2026 09:00:00 GMT+0000 (GMT)", "2026-03-02 09:15"]) assert.equal(parseDay(text), day, text);
  for (const text of ["2026-02-30", "Created", "14", "31/Foo/26"]) assert.equal(parseDay(text), null, text);
});

test("a column of counts becomes arrivals; dated counts are summed per day or week", () => {
  assert.deepEqual(parsed("opened\n3\n0\n12\n"), { arrivals: [3, 0, 12], start: null, skipped: 1, dated: null });
  const dated = "date,opened\n2026-03-02,4\n2026-03-03,6\n2026-03-05,1\n2026-03-09,2";
  assert.deepEqual(parsed(dated).arrivals, [4, 6, 0, 1, 0, 0, 0, 2]);
  assert.deepEqual(parsed(dated, "week"), { arrivals: [11, 2], start: "2026-03-02", skipped: 1, dated: null });
});

test("a pasted Created column is tallied, gaps included", () => {
  const created = "Created\n2026-03-02T10:00:00Z\n2026-03-02T16:00:00Z\n2026-03-04T09:00:00Z\n2026-03-10T09:00:00Z";
  assert.deepEqual(parsed(created).arrivals, [2, 0, 1, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(parsed(created, "week").arrivals, [3, 1]);
});

test("cells may hold separators, quotes and line breaks", () => {
  assert.deepEqual(parseTable('a,b\n"one, two","say ""hi""\nthere"\n\n3,4'), [["a", "b"], ["one, two", 'say "hi"\nthere'], ["3", "4"]]);
});

test("a whole Jira export gives up its events, in order, one per date column", () => {
  const rows = ["Issue key,Summary,Created,Updated,Resolved,In review,Due date,Closed"];
  const on = (day: number) => `${String(1 + (day % 28)).padStart(2, "0")}/${["Mar", "Apr", "May"][Math.floor(day / 28)]}/26 9:15 AM`;
  for (let item = 0; item < 60; item += 1) rows.push(`AB-${item},"Fix the thing, again",${on(item)},${on(83)},${on(item + 5)},${on(item + 2)},${on(80)},${on(item + 5)}`);
  const { arrivals, start, dated, skipped } = parsed(rows.join("\n"));
  assert.equal(start, "2026-03-01");
  assert.equal(arrivals[0], 1);
  assert.equal(skipped, 0);
  assert.deepEqual(dated?.names, ["Created", "In review", "Resolved"], "no due dates, no updates, and closed is resolved again");
  assert.deepEqual([...dated!.rows[3]], [3, 5, 8]);
});

test("GitHub's JSON and Linear's CSV work as exported", () => {
  const json = JSON.stringify([{ number: 1, createdAt: "2026-03-02T09:00:00Z", mergedAt: "2026-03-04T09:00:00Z" }, { number: 2, createdAt: "2026-03-03T09:00:00Z", mergedAt: null }]);
  assert.deepEqual(parsed(json).arrivals, [1, 1]);
  assert.deepEqual(parsed("ID,Team,Title,Status,Created,Completed\nX-1,Core,One,Done,2026-03-02T09:00:00.000Z,\nX-2,Core,Two,Todo,2026-03-04T09:00:00.000Z,").arrivals, [1, 0, 1]);
});

test("unusable pastes explain themselves", () => {
  assert.match(failure("hello\nworld"), /No counts or dates/);
  assert.match(failure("4\n2026-03-02"), /not both/);
  assert.match(failure("2020-01-01\n2026-01-01"), /span 2,?193 days.*per week/);
  assert.match(failure("1\n".repeat(1001)), /limit is 1000/);
  assert.match(failure("[{"), /JSON/);
});

test("a busy day is the 90th percentile of the days with any work", () => {
  assert.equal(busyDay([0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 9);
});

test("a line survives the share link", () => {
  const line = normalizeLine({
    steps: [{ name: "Code review: PRs", capacity: 6.5, hands: 3, open: 31, variation: 0.4, away: 2.25, awaySpread: 0.8 }, { name: "QA & merge", capacity: 4, visits: 0.6, open: 8 }],
    wipLimit: 5,
    arrivals: [3, 0, 7],
    unit: "week",
    start: "2026-03-02",
  });
  assert.ok(line);
  assert.deepEqual(decodeLine(`#${encodeLine(line)}`), line);
  assert.equal(decodeLine("#a=1,2"), null);
});

test("a link carries the doubts too, and damaged ones are dropped", () => {
  const line = normalizeLine({ steps: [{ name: "Review", capacity: 6, hands: 2 }, { name: "Merge", capacity: 9 }], arrivals: [3, 4, 0, 7] });
  assert.ok(line);
  const draws = Array.from({ length: 40 }, (_, index) => ({ capacity: 5 + index * 0.1, hands: 1 + (index % 5), variation: 0.5, away: 2, awaySpread: 0.7, shape: Array.from({ length: 24 }, (_, knot) => knot / 4) }));
  const belief: Belief = { steps: [{ base: { capacity: 6, hands: 2, variation: 1, away: 0, awaySpread: 0 }, draws }, null] };
  const link = encodeLine(line, belief);
  assert.ok(link.length < 900, `${link.length} characters`);
  const back = decodeBelief(link, line);
  assert.equal(back?.steps[0]?.draws.length, 12);
  assert.equal(back?.steps[1], null);
  assert.ok(simulate(possible(line, back, 3), 3).done.every(Number.isFinite));
  assert.equal(decodeBelief(link.replace(/&b=[^_]+/, "&b=zz"), line), null);
  assert.equal(decodeBelief("a=1&b=0.0.0_0.0.0", line), null);
  assert.equal(decodeBelief(`${encodeLine(line)}`, line), null);
});

test("links made by version 2 open the line they described", () => {
  const line = decodeLine("#s=Review%3A3&s=Merge%3A2&wip=2&unit=day&start=2026-03-02&a=4,1,0,1");
  assert.deepEqual(line, {
    steps: [
      { name: "Review", capacity: 3, hands: 1, visits: 1, open: 127, variation: 1, away: 0, awaySpread: 0 },
      { name: "Merge", capacity: 2, hands: 1, visits: 1, open: 127, variation: 1, away: 0, awaySpread: 0 },
    ],
    wipLimit: 2,
    arrivals: [4, 1, 0, 1],
    unit: "day",
    start: "2026-03-02",
  });
});
