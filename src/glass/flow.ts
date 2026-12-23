// A run as a stream of moments the drawing can play back: who is at which step at any time, and
// whether they are out of anyone's hands there or in line for a turn. Each step has two phases,
// 2 × step while away and 2 × step + 1 once in line.
import { type Line } from "../engine/line.ts";
import { type Run } from "../engine/simulate.ts";

export type Flow = {
  steps: number;
  count: number;
  lump: number;
  /** Every move in time order. `to` is the phase the item goes to; `2 × steps` means out. */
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
    for (let step = 0; step < steps; step += 1) {
      const [enter, ready] = [run.enter[step][item], run.ready[step][item]];
      if (Number.isNaN(enter)) continue;
      if (ready > enter) moves.push([enter, item, step * 2]);
      moves.push([ready, item, step * 2 + 1]);
    }
    moves.push([run.done[item], item, steps * 2]);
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

/** Items at each step, how many of those are in line there, and the whole line, at the end of each day. */
export type Counts = { here: Uint32Array[]; waiting: Uint32Array[]; total: Uint32Array };

export function dailyCounts(flow: Flow, days: number): Counts {
  const present = new Int32Array(flow.steps * 2 + 1);
  const at = new Int16Array(flow.count).fill(-1);
  const empty = () => Array.from({ length: flow.steps }, () => new Uint32Array(days));
  const counts: Counts = { here: empty(), waiting: empty(), total: new Uint32Array(days) };
  for (let day = 0, move = 0; day < days; day += 1) {
    for (; move < flow.times.length && flow.times[move] < day + 1; move += 1) {
      const item = flow.items[move];
      if (at[item] >= 0) present[at[item]] -= 1;
      at[item] = flow.to[move];
      present[at[item]] += 1;
    }
    for (let step = 0; step < flow.steps; step += 1) {
      counts.waiting[step][day] = present[step * 2 + 1] * flow.lump;
      counts.here[step][day] = (present[step * 2] + present[step * 2 + 1]) * flow.lump;
      counts.total[day] += counts.here[step][day];
    }
  }
  return counts;
}
