// The simulator against results that are known exactly. The tests assert these and the page
// prints them, from the same code.
import { type Line, normalizeLine } from "./line.ts";
import { stream } from "./random.ts";
import { simulate } from "./simulate.ts";
import { limitedThroughput, meanWait, meanWaitGeneral, timeInSystemPercentile } from "./theory.ts";

export type Check = { name: string; unit: string; exact: number; simulated: number; margin: number };

/** Independent daily counts with a Poisson distribution, which is what the formulas assume. */
export function poissonDays(perDay: number, days: number, seed: number) {
  const random = stream(seed, 404);
  const floor = Math.exp(-perDay);
  return Array.from({ length: days }, () => {
    let count = 0;
    for (let product = random(); product > floor; product *= random()) count += 1;
    return count;
  });
}

const steps = (...rates: [capacity: number, hands?: number, variation?: number][]) => rates.map(([capacity, hands = 1, variation = 1], index) => ({ name: `Step ${index + 1}`, capacity, hands, variation }));

function line(input: Parameters<typeof normalizeLine>[0]): Line {
  const result = normalizeLine(input);
  if (!result) throw new Error("A check describes a line that can't run.");
  return result;
}

function estimate(runs: number, measure: (seed: number) => number) {
  const values = Array.from({ length: runs }, (_, index) => measure(index + 1));
  const mean = values.reduce((sum, value) => sum + value, 0) / runs;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (runs - 1);
  return { simulated: mean, margin: 1.96 * Math.sqrt(variance / runs) };
}

const WARM_UP = 100;
const DAYS = 1000;

/** Mean over the visits that joined a step after the warm-up. */
function waitAt(setup: Omit<Parameters<typeof normalizeLine>[0], "arrivals">, perDay: number, step: number) {
  return (seed: number) => {
    const run = simulate(line({ ...setup, arrivals: poissonDays(perDay, DAYS, seed) }), seed);
    let sum = 0;
    let count = 0;
    for (let item = 0; item < run.count; item += 1) {
      if (run.arrive[item] < WARM_UP) continue;
      sum += run.begin[step][item] - run.enter[step][item];
      count += 1;
    }
    return sum / count;
  };
}

export function closedFormChecks(runs = 60): Check[] {
  const tandem = { steps: steps([10], [12]) };
  return [
    { name: "One hand, 80% busy: mean wait (M/M/1)", unit: "days", exact: meanWait(8, 10, 1), ...estimate(runs, waitAt(tandem, 8, 0)) },
    { name: "The step after it, 67% busy (Burke's theorem)", unit: "days", exact: meanWait(8, 12, 1), ...estimate(runs, waitAt(tandem, 8, 1)) },
    { name: "Three hands, 80% busy (M/M/c, Erlang C)", unit: "days", exact: meanWait(12, 5, 3), ...estimate(runs, waitAt({ steps: steps([15, 3], [99_999]) }, 12, 0)) },
    { name: "Every job the same size, 80% busy (Pollaczek–Khinchine)", unit: "days", exact: meanWaitGeneral(8, 10, 0), ...estimate(runs, waitAt({ steps: steps([10, 1, 0], [99_999]) }, 8, 0)) },
    {
      name: "85th percentile time at one step, 80% busy (M/M/1)",
      unit: "days",
      exact: timeInSystemPercentile(8, 10, 0.85),
      ...estimate(runs, (seed) => {
        const run = simulate(line({ steps: steps([10], [99_999]), arrivals: poissonDays(8, DAYS, seed) }), seed);
        const times = [...run.leave[0].keys()].filter((item) => run.arrive[item] >= WARM_UP).map((item) => run.leave[0][item] - run.enter[0][item]);
        times.sort((left, right) => left - right);
        return times[Math.floor(times.length * 0.85)];
      }),
    },
    {
      name: "Output of two steps with a limit of 2 between them",
      unit: "a day",
      exact: limitedThroughput(10, 12, 2),
      ...estimate(runs, (seed) => {
        const run = simulate(line({ steps: steps([10], [12]), wipLimit: 2, arrivals: [6000] }), seed);
        return run.count / run.done.reduce((latest, time) => Math.max(latest, time), 0);
      }),
    },
  ];
}
