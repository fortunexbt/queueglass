// Does it recover a line it can't see, and is its advice any good? Make a line, run it, keep
// only the two dates per item, infer the line back, and compare with the truth: were the ranges
// right, did changes help as often as the odds said, and how much of the best possible saving
// did the recommended change get?
//
//   node scripts/calibrate.ts <folder for partial results> <cases> [first] [step]
//
// Picks up where it left off, and writes data/calibration.json from the cases run so far.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { WEEKDAYS, openDaysPerWeek } from "../src/engine/calendar.ts";
import { type StepRecord, type Traits, finish, inferStep, rangeOf, replayStep } from "../src/engine/infer.ts";
import { type Line, type Step } from "../src/engine/line.ts";
import { stream } from "../src/engine/random.ts";
import { baselineRuns, candidateChanges, pullLever, rankLevers, studyLine, worthOf } from "../src/engine/study.ts";

const [folder, total = "100", first = "0", stride = "1"] = process.argv.slice(2);
if (!folder) throw new Error("node scripts/calibrate.ts <folder> <cases>");
mkdirSync(folder, { recursive: true });
const KEYS = ["capacity", "hands", "variation", "away"] as const;
/** Enough runs of the true line for the true saving to be known well. */
const TRUTH_RUNS = 60;

type Result = {
  held: Record<(typeof KEYS)[number], boolean>;
  open: boolean;
  capacityError: number;
  load: number;
  /** Per change: the stated share of lines it helped in, and whether it truly helped. */
  levers: { stated: number; helped: boolean }[];
  /** Saving of the recommended change and of the best one, in days. Null when it advised nothing. */
  got: number | null;
  best: number;
  worth: number;
};

function runCase(seed: number): Result {
  const random = stream(seed, 911);
  const between = (low: number, high: number) => low + random() * (high - low);
  // Arrivals: weekdays only, a rate that wanders from week to week, luck on top.
  const days = Math.round(between(150, 300));
  const perDay = between(2, 9);
  const arrivals = Array.from({ length: days }, (_, day) => {
    if (day % 7 > 4) return 0;
    const mean = perDay * (1 + 0.3 * Math.sin((day / 7) * 0.7 + seed));
    let count = 0;
    for (let product = random(); product > Math.exp(-mean); product *= random()) count += 1;
    return count;
  });
  const items = arrivals.reduce((sum, count) => sum + count, 0);
  const open = [WEEKDAYS, WEEKDAYS, WEEKDAYS, 8, 9, 127][Math.floor(random() * 6)];
  const rate = items / ((days * openDaysPerWeek(open)) / 7);
  const load = between(0.12, 0.97);
  const away = Math.exp(between(Math.log(0.1), Math.log(20)));
  const truth: Traits = {
    capacity: rate / load,
    hands: Math.max(1, Math.round(Math.exp(random() * Math.log(Math.max(3, rate * away * 1.5))))),
    variation: between(0, 1.8),
    away,
    awaySpread: between(0.1, 1.2),
  };
  const reached = Int32Array.from(arrivals.flatMap((count, day) => Array<number>(count).fill(day)));
  const record: StepRecord = { reached, left: new Int32Array(0), end: days, firstWeekday: 0 };
  record.left = replayStep(record, open, truth, random);

  const inferred = finish(inferStep(record, seed));
  const lineOf = (traits: Traits, mask: number): Line => ({ steps: [{ name: "Step", visits: 1, open: mask, ...traits, shape: undefined } as Step], wipLimit: null, arrivals, unit: "day", start: null });
  const middle = (key: (typeof KEYS)[number] | "awaySpread") => rangeOf(inferred.draws, key).middle;
  const base: Traits = { capacity: middle("capacity"), hands: middle("hands"), variation: middle("variation"), away: middle("away"), awaySpread: middle("awaySpread") };
  const belief = { steps: [{ draws: inferred.draws, base }] };
  const guess = lineOf(base, inferred.open);
  const worth = worthOf(studyLine(guess, 20, belief).spread.p85);
  const baseline = baselineRuns(guess, 40, belief);
  const levers = candidateChanges(guess, belief).map((change) => pullLever(change, baseline, worth));

  const real = baselineRuns(lineOf(truth, open), TRUTH_RUNS);
  const savings = new Map(levers.map((lever) => [lever, pullLever(lever.change, real, worth).saved]));
  const advised = rankLevers(levers).filter(({ change, helped, runs }) => change.kind !== "alike" && helped >= runs / 2)[0];
  const held = Object.fromEntries(
    KEYS.map((key) => {
      const { low, high } = rangeOf(inferred.draws, key);
      return [key, truth[key] >= low * 0.999 && truth[key] <= high * 1.001];
    }),
  ) as Result["held"];
  return {
    held,
    open: inferred.open === open,
    capacityError: base.capacity / truth.capacity - 1,
    load,
    levers: levers.map((lever) => ({ stated: lever.helped / lever.runs, helped: savings.get(lever)! >= worth })),
    got: advised ? savings.get(advised)! : null,
    best: Math.max(...levers.filter(({ change }) => change.kind !== "alike").map((lever) => savings.get(lever)!)),
    worth,
  };
}

const count = Number(total);
const fileOf = (seed: number) => path.join(folder, `${seed}.json`);
for (let seed = Number(first); seed < count; seed += Number(stride)) {
  if (existsSync(fileOf(seed))) continue;
  const result = runCase(seed + 1000);
  writeFileSync(fileOf(seed), JSON.stringify(result));
  console.log(seed, `load ${result.load.toFixed(2)}`, result.held, `capacity off by ${(result.capacityError * 100).toFixed(0)}%`, `got ${result.got?.toFixed(2)} of ${result.best.toFixed(2)}, worth ${result.worth}`);
}

{
  const seeds = Array.from({ length: count }, (_, seed) => seed).filter((seed) => existsSync(fileOf(seed)));
  const results: Result[] = seeds.map((seed) => JSON.parse(readFileSync(fileOf(seed), "utf8")));
  const share = (hits: boolean[]) => (hits.length ? hits.filter(Boolean).length / hits.length : null);
  const levers = results.flatMap((result) => result.levers);
  const bands = [
    [0, 0.1],
    [0.1, 0.5],
    [0.5, 0.9],
    [0.9, 1.01],
  ].map(([from, to]) => {
    const inside = levers.filter(({ stated }) => stated >= from && stated < to);
    return { from, to: Math.min(1, to), changes: inside.length, stated: inside.reduce((sum, { stated }) => sum + stated, 0) / Math.max(1, inside.length), helped: share(inside.map(({ helped }) => helped)) };
  });
  const busy = results.filter(({ load }) => load >= 0.7).map(({ capacityError }) => Math.abs(capacityError)).sort((a, b) => a - b);
  const advised = results.filter(({ got }) => got !== null);
  const silent = results.filter(({ got }) => got === null);
  const summary = {
    cases: results.length,
    open: share(results.map(({ open }) => open)),
    held: Object.fromEntries(KEYS.map((key) => [key, share(results.map(({ held }) => held[key]))])),
    busyCases: busy.length,
    busyCapacityError: busy[busy.length >> 1],
    bands,
    advised: advised.length,
    advisedHelped: share(advised.map(({ got, worth }) => got! >= worth)),
    /** Of the saving the best single change would have made, how much the advice made. */
    shareOfBest: advised.reduce((sum, { got }) => sum + Math.max(0, got!), 0) / advised.reduce((sum, { best }) => sum + Math.max(0, best), 0),
    silent: silent.length,
    silentRight: share(silent.map(({ best, worth }) => best < worth)),
  };
  console.log(JSON.stringify(summary, null, 1));
  writeFileSync(path.join(import.meta.dirname, "..", "data", "calibration.json"), `${JSON.stringify(summary, null, 1)}\n`);
}
