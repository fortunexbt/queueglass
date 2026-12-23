// A run as a stream of moments the drawing can play back: who is at which step at any time.
import { type Line } from "../engine/line.ts";
import { type Run } from "../engine/simulate.ts";

export type Flow = {
  steps: number;
  count: number;
  lump: number;
  /** Every arrival and departure in time order. `step` is where the item goes; `steps` means out. */
  times: Float64Array;
  items: Uint32Array;
  to: Uint8Array;
  arrive: Float64Array;
  end: number;
};

/** `every` keeps one item in that many, for lines too busy to draw item by item. */
export function buildFlow(line: Line, run: Run, every = 1): Flow {
  const steps = line.steps.length;
  const moves: [time: number, item: number, to: number][] = [];
  for (let item = 0; item < run.count; item += every) {
    for (let step = 0; step < steps; step += 1) if (!Number.isNaN(run.enter[step][item])) moves.push([run.enter[step][item], item, step]);
    moves.push([run.done[item], item, steps]);
  }
  // Moves of one item at one moment keep their order: the sort is stable.
  moves.sort((left, right) => left[0] - right[0]);
  return {
    steps,
    count: run.count,
    lump: run.lump,
    times: Float64Array.from(moves, (move) => move[0]),
    items: Uint32Array.from(moves, (move) => move[1]),
    to: Uint8Array.from(moves, (move) => move[2]),
    arrive: run.arrive,
    end: moves.at(-1)?.[0] ?? 0,
  };
}

/** Index of the first move after `time`. */
export function movesUntil({ times }: Flow, time: number) {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] <= time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Items at each step, at the end of each day. The last column is the whole line. */
export function dailyCounts(flow: Flow, days: number): Uint32Array[] {
  const present = new Int32Array(flow.steps);
  const at = new Int16Array(flow.count).fill(-1);
  const counts = Array.from({ length: flow.steps + 1 }, () => new Uint32Array(days));
  for (let day = 0, move = 0; day < days; day += 1) {
    for (; move < flow.times.length && flow.times[move] < day + 1; move += 1) {
      const item = flow.items[move];
      if (at[item] >= 0) present[at[item]] -= 1;
      at[item] = flow.to[move] === flow.steps ? -1 : flow.to[move];
      if (at[item] >= 0) present[at[item]] += 1;
    }
    let total = 0;
    for (let step = 0; step < flow.steps; step += 1) {
      counts[step][day] = present[step] * flow.lump;
      total += counts[step][day];
    }
    counts[flow.steps][day] = total;
  }
  return counts;
}
