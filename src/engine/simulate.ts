// One run of a line, item by item in continuous time. Items arrive in the period they were
// recorded in, at a random moment of it. At a step an item may first spend time out of
// everyone's hands (`away`), then queues for a hand. Each step serves oldest first with `hands` parallel
// servers, only while it is open. With a WIP limit, a finished item keeps its place, and the
// hand that did it, until the next step has room.
import { type Calendar, calendar, openDaysPerWeek } from "./calendar.ts";
import { type Line } from "./line.ts";
import { fromShape, jobSizes, normal, normalShare, stream } from "./random.ts";

/** Above this many items per run, several items move together as one lump. */
export const ITEM_BUDGET = 30_000;

export type Run = {
  /** Items each simulated lump stands for. 1 unless the line is very busy. */
  lump: number;
  count: number;
  arrive: Float64Array;
  /** Per step and item: when it joined the step, or NaN when it skipped it. */
  enter: Float64Array[];
  /** When nothing but this step's own capacity was in the way. */
  ready: Float64Array[];
  /** When a hand picked it up. */
  begin: Float64Array[];
  /** When the work on it was finished. */
  finish: Float64Array[];
  /** When it left for the next step. Later than `finish` only when that step was full. */
  leave: Float64Array[];
  done: Float64Array;
};

/** Everything random about a run, drawn before any capacity is known. */
export type Draw = { lump: number; arrive: Float64Array; sizes: Float64Array[]; luck: Float64Array[]; visits: Uint8Array[] };

export const periodDays = (line: Pick<Line, "unit">) => (line.unit === "week" ? 7 : 1);

export function firstWeekday(line: Pick<Line, "start">) {
  return line.start ? (new Date(`${line.start}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
}

/** Items a step finishes per open day when it always has work. */
export function dailyRate(line: Line, index: number) {
  const step = line.steps[index];
  return line.unit === "week" ? step.capacity / openDaysPerWeek(step.open) : step.capacity;
}

export function draw(line: Line, seed: number): Draw {
  const total = line.arrivals.reduce((sum, count) => sum + count, 0);
  const lump = Math.max(1, Math.ceil(total / ITEM_BUDGET));
  const count = Math.round(total / lump);
  const arrive = new Float64Array(count);
  const random = stream(seed, 101);
  const days = periodDays(line);
  // A week's arrivals land on the days the first step is open.
  const week = calendar(line.steps[0].open, firstWeekday(line));
  let filled = 0;
  let seen = 0;
  for (const [period, arrivals] of line.arrivals.entries()) {
    seen += arrivals;
    const until = Math.min(count, Math.round(seen / lump));
    const from = filled;
    for (; filled < until; filled += 1) {
      const moment = random();
      if (days === 1) arrive[filled] = period + moment;
      else {
        const opens = week.openTime(period * 7);
        arrive[filled] = week.closingTime(opens + moment * openDaysPerWeek(line.steps[0].open));
      }
    }
    arrive.subarray(from, filled).sort();
  }
  return {
    lump,
    arrive,
    sizes: line.steps.map(({ variation }, step) => jobSizes(stream(seed, 202, step), variation, count, lump)),
    // Standard normals: how long each item is away relative to the others, whatever the median.
    luck: line.steps.map(({ away }, step) => {
      const outside = stream(seed, 505, step);
      return away > 0 ? Float64Array.from({ length: count }, () => normal(outside)) : new Float64Array(count);
    }),
    visits: line.steps.map(({ visits }, step) => {
      const route = stream(seed, 303, step);
      return Uint8Array.from({ length: count }, () => (route() < visits ? 1 : 0));
    }),
  };
}

export function simulate(line: Line, seed: number, drawn = draw(line, seed)): Run {
  return line.wipLimit === null ? simulateOpen(line, drawn) : simulateLimited(line, drawn, line.wipLimit);
}

function prepare(line: Line, { lump, arrive, sizes, luck }: Draw) {
  const count = arrive.length;
  const empty = () => line.steps.map(() => new Float64Array(count).fill(NaN));
  const weekday = firstWeekday(line);
  const calendars: Calendar[] = line.steps.map((step) => calendar(step.open, weekday));
  const work = line.steps.map((step, index) => (step.hands * lump) / dailyRate(line, index));
  const leave = empty();
  const finished = line.wipLimit === null ? leave : empty();
  const run: Run = { lump, count, arrive, enter: empty(), ready: empty(), begin: empty(), finish: finished, leave, done: new Float64Array(count) };
  const finish = (step: number, item: number, from: number) => {
    const { openTime, closingTime } = calendars[step];
    return Math.max(from, closingTime(openTime(from) + sizes[step][item] * work[step]));
  };
  const back = (step: number, item: number, from: number) => {
    const { away, awaySpread, shape } = line.steps[step];
    if (shape) return from + fromShape(shape, normalShare(luck[step][item]));
    return away > 0 ? from + away * Math.exp(awaySpread * luck[step][item]) : from;
  };
  return { count, calendars, run, finish, back };
}

/** Without a limit nothing downstream can hold a step up, so each step is solved in one pass. */
export function simulateOpen(line: Line, drawn: Draw): Run {
  const { count, calendars, run, finish, back } = prepare(line, drawn);
  const ready = Float64Array.from(drawn.arrive);
  let order = Uint32Array.from({ length: count }, (_, item) => item);
  for (const [step, { hands, away }] of line.steps.entries()) {
    if (away > 0) {
      for (let item = 0; item < count; item += 1) {
        if (!drawn.visits[step][item]) continue;
        run.enter[step][item] = ready[item];
        ready[item] = back(step, item, ready[item]);
      }
      order = order.sort((left, right) => ready[left] - ready[right]);
    }
    const free = new Float64Array(hands).fill(-Infinity);
    const served: number[] = [];
    const skipped: number[] = [];
    for (const item of order) {
      if (!drawn.visits[step][item]) {
        skipped.push(item);
        continue;
      }
      let hand = 0;
      for (let other = 1; other < hands; other += 1) if (free[other] < free[hand]) hand = other;
      const begin = calendars[step].nextOpen(Math.max(ready[item], free[hand]));
      const leave = finish(step, item, begin);
      if (away <= 0) run.enter[step][item] = ready[item];
      run.ready[step][item] = ready[item];
      run.begin[step][item] = begin;
      run.leave[step][item] = leave;
      free[hand] = leave;
      ready[item] = leave;
      // With several hands a short job can overtake a long one.
      let at = served.length;
      served.push(item);
      while (at > 0 && ready[served[at - 1]] > leave) {
        served[at] = served[at - 1];
        at -= 1;
      }
      served[at] = item;
    }
    const merged = new Uint32Array(count);
    for (let at = 0, left = 0, right = 0; at < count; at += 1) {
      const fromServed = right >= skipped.length || (left < served.length && ready[served[left]] <= ready[skipped[right]]);
      merged[at] = fromServed ? served[left++] : skipped[right++];
    }
    order = merged;
  }
  run.done.set(ready);
  return run;
}

/** With a limit, a full step stops the one before it, so the whole line is replayed event by event. */
export function simulateLimited(line: Line, drawn: Draw, limit: number): Run {
  const { count, calendars, run, finish, back } = prepare(line, drawn);
  if (run.finish === run.leave) run.finish = run.leave.map(() => new Float64Array(count).fill(NaN));
  const last = line.steps.length;
  // A lump counts as one item against the limit, so scale the limit with it.
  const room = Math.max(1, Math.round(limit / drawn.lump));
  const present = new Int32Array(last);
  const busy = new Int32Array(last);
  const queues: number[][] = line.steps.map(() => []);
  const heads = new Int32Array(last);
  // Finished items waiting for room at a step, oldest first, with the step still holding them.
  const held: [item: number, from: number][][] = line.steps.map(() => []);
  const events = new EventHeap();

  const nextStep = (item: number, from: number) => {
    let step = from + 1;
    while (step < last && !drawn.visits[step][item]) step += 1;
    return step;
  };
  const serve = (step: number, now: number) => {
    while (busy[step] < line.steps[step].hands && heads[step] < queues[step].length) {
      const item = queues[step][heads[step]++];
      busy[step] += 1;
      const begin = calendars[step].nextOpen(now);
      run.begin[step][item] = begin;
      events.push(finish(step, item, begin), item, step);
    }
  };
  const vacate = (step: number, now: number) => {
    if (step < 0) return;
    busy[step] -= 1;
    present[step] -= 1;
    serve(step, now);
    const waiting = held[step][0];
    if (waiting && present[step] < room) {
      held[step].shift();
      join(waiting[0], waiting[1], step, now);
    }
  };
  const join = (item: number, from: number, step: number, now: number) => {
    if (from >= 0) run.leave[from][item] = now;
    if (step === last) run.done[item] = now;
    else {
      run.enter[step][item] = now;
      present[step] += 1;
      const ready = back(step, item, now);
      run.ready[step][item] = ready;
      if (ready > now) events.push(ready, item, step, true);
      else {
        queues[step].push(item);
        serve(step, now);
      }
    }
    vacate(from, now);
  };
  const advance = (item: number, from: number, now: number) => {
    const step = nextStep(item, from);
    if (step < last && step > 0 && (present[step] >= room || held[step].length > 0)) held[step].push([item, from]);
    else join(item, from, step, now);
  };

  let arriving = 0;
  while (arriving < count || events.size > 0) {
    if (arriving < count && (events.size === 0 || run.arrive[arriving] <= events.time)) {
      advance(arriving, -1, run.arrive[arriving]);
      arriving += 1;
    } else {
      const { time, item, step, returning } = events.pop();
      if (returning) {
        queues[step].push(item);
        serve(step, time);
      } else {
        run.finish[step][item] = time;
        advance(item, step, time);
      }
    }
  }
  return run;
}

class EventHeap {
  private heap: { time: number; item: number; step: number; returning: boolean }[] = [];
  get size() {
    return this.heap.length;
  }
  get time() {
    return this.heap[0].time;
  }
  push(time: number, item: number, step: number, returning = false) {
    const { heap } = this;
    const entry = { time, item, step, returning };
    let at = heap.length;
    heap.push(entry);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (heap[parent].time <= time) break;
      heap[at] = heap[parent];
      at = parent;
    }
    heap[at] = entry;
  }
  pop() {
    const { heap } = this;
    const top = heap[0];
    const entry = heap.pop()!;
    if (heap.length > 0) {
      let at = 0;
      for (;;) {
        let child = at * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1].time < heap[child].time) child += 1;
        if (heap[child].time >= entry.time) break;
        heap[at] = heap[child];
        at = child;
      }
      heap[at] = entry;
    }
    return top;
  }
}
