import assert from "node:assert/strict";
import test from "node:test";

import { busyDay, parseArrivals, parseDay, parseTable } from "../src/engine/arrivals.ts";
import { normalizeLine } from "../src/engine/line.ts";
import { decodeLine, encodeLine } from "../src/engine/share.ts";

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
  assert.deepEqual(parsed("opened\n3\n0\n12\n"), { arrivals: [3, 0, 12], start: null, skipped: 1, finished: null });
  const dated = "date,opened\n2026-03-02,4\n2026-03-03,6\n2026-03-05,1\n2026-03-09,2";
  assert.deepEqual(parsed(dated).arrivals, [4, 6, 0, 1, 0, 0, 0, 2]);
  assert.deepEqual(parsed(dated, "week"), { arrivals: [11, 2], start: "2026-03-02", skipped: 1, finished: null });
});

test("a pasted Created column is tallied, gaps included", () => {
  const created = "Created\n2026-03-02T10:00:00Z\n2026-03-02T16:00:00Z\n2026-03-04T09:00:00Z\n2026-03-10T09:00:00Z";
  assert.deepEqual(parsed(created).arrivals, [2, 0, 1, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(parsed(created, "week").arrivals, [3, 1]);
});

test("cells may hold separators, quotes and line breaks", () => {
  assert.deepEqual(parseTable('a,b\n"one, two","say ""hi""\nthere"\n\n3,4'), [["a", "b"], ["one, two", 'say "hi"\nthere'], ["3", "4"]]);
});

test("a whole Jira export finds its own Created and Resolved columns", () => {
  const rows = ["Issue key,Summary,Created,Resolved"];
  for (let week = 0; week < 4; week += 1) {
    const day = String(2 + week * 7).padStart(2, "0");
    for (let item = 0; item < 3; item += 1) rows.push(`AB-${week}${item},"Fix the thing, again",${day}/Mar/26 9:15 AM,${String(5 + week * 7).padStart(2, "0")}/Mar/26 4:00 PM`);
  }
  const { arrivals, start, finished, skipped } = parsed(rows.join("\n"));
  assert.equal(start, "2026-03-02");
  assert.equal(arrivals[0], 3);
  assert.equal(arrivals[7], 3);
  assert.equal(skipped, 0);
  assert.deepEqual(finished, { count: 12, p50: 3, p85: 3, open: 0b0001000, perOpenDay: 3 });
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
