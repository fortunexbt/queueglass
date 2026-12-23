// The hidden step. A tracker records when an item reached a step and when it left, and nothing
// about what happened in between. This works backwards: which weekdays the step runs, how much
// it can clear, how many items it works on at once, how uneven the jobs are, and how long items
// sit where no capacity can touch them.
//
// The likelihood of a queue like this has no usable form, so the inference is by simulation:
// approximate Bayesian computation, with a regression that learns which summaries of the record
// speak to which parameter (Fearnhead and Prangle, 2012) and a local-linear correction
// (Beaumont, Zhang and Balding, 2002). The outside wait has no assumed shape: for every
// candidate step it is whatever makes the simulated times match the recorded ones, so a
// candidate is judged only on what its queue does. The answer is a set of steps that could all have
// produced the record, so what the record can't settle stays visibly unsettled.
import { DAY_NAMES, type OpenDays, calendar, isOpen, openDaysPerWeek } from "./calendar.ts";
import { type Random, fromShape, jobSizes, normal, stream } from "./random.ts";

/** Days counted from the first arrival. `left` is -1 for items still there when the record ends. */
export type StepRecord = { reached: Int32Array; left: Int32Array; end: number; firstWeekday: number };
/** `shape` holds the outside wait's percentiles; `away` and `awaySpread` sum it up. */
export type Traits = { capacity: number; hands: number; variation: number; away: number; awaySpread: number; shape?: number[] };
export type Inferred = {
  open: OpenDays;
  draws: Traits[];
  /** Largest gap between the record and what the draws produce, in simulator standard deviations. */
  misfit: number;
  sims: number;
};

/** Searched: how busy the step is, log hands, variation. */
const SIZE = 3;
const KNOTS = 24;
const STRETCH = 1.4;

/** The weekdays that carry the work: at least a fifth of an even share of a five-day week. */
export function inferOpenDays({ left, firstWeekday }: StepRecord): OpenDays {
  const perWeekday = new Float64Array(7);
  let total = 0;
  for (const day of left) {
    if (day < 0) continue;
    perWeekday[(day + firstWeekday) % 7] += 1;
    total += 1;
  }
  let open = 0;
  for (const weekday of DAY_NAMES.keys()) if (perWeekday[weekday] > total * 0.05) open |= 1 << weekday;
  return open || 127;
}

/** One possible history of the step: the day each item leaves, or -1 if after the record ends. */
export function replayStep(record: StepRecord, open: OpenDays, traits: Traits, random: Random, out = new Int32Array(record.reached.length)) {
  const { reached, end, firstWeekday } = record;
  const count = reached.length;
  const { openTime, closingTime, nextOpen } = calendar(open, firstWeekday);
  const ready = new Float64Array(count);
  // Time and item share one number, so the order comes from a plain numeric sort.
  const order = new Float64Array(count);
  for (let item = 0; item < count; item += 1) {
    const away = traits.shape ? fromShape(traits.shape, random()) : traits.away * Math.exp(traits.awaySpread * normal(random));
    ready[item] = reached[item] + random() + away;
    order[item] = Math.floor(Math.min(8000, ready[item]) * 1e6) * count + item;
  }
  order.sort();
  const sizes = jobSizes(random, traits.variation, count);
  const hands = Math.max(1, Math.round(traits.hands));
  const work = hands / traits.capacity;
  // A binary heap of when each hand is next free.
  const free = new Float64Array(hands).fill(-Infinity);
  for (const key of order) {
    const item = key % count;
    const begin = nextOpen(Math.max(ready[item], free[0]));
    const leave = Math.max(begin, closingTime(openTime(begin) + sizes[item] * work));
    out[item] = leave < end ? Math.floor(leave) : -1;
    let at = 0;
    for (;;) {
      let child = at * 2 + 1;
      if (child >= hands) break;
      if (child + 1 < hands && free[child + 1] < free[child]) child += 1;
      if (free[child] >= leave) break;
      free[at] = free[child];
      at = child;
    }
    free[at] = leave;
  }
  return out;
}

const quantile = (sorted: ArrayLike<number>, share: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0);

/** What a record looks like from outside, as a short vector of numbers. */
export function summarise(record: StepRecord, left: Int32Array, open: OpenDays): Float64Array {
  const { reached, end, firstWeekday } = record;
  const arrivals = new Float64Array(end);
  const departures = new Float64Array(end);
  const gaps: number[] = [];
  let closed = 0;
  for (let item = 0; item < reached.length; item += 1) {
    arrivals[reached[item]] += 1;
    if (left[item] < 0) continue;
    departures[left[item]] += 1;
    gaps.push(left[item] - reached[item]);
    closed += 1;
  }
  const sorted = Float64Array.from(gaps).sort();
  const outputs: number[] = [];
  const stocks: number[] = [];
  const stockAt = new Float64Array(end + 1);
  for (let day = 0, stock = 0; day < end; day += 1) {
    stock += arrivals[day];
    stockAt[day] = stock;
    if (isOpen(open, (day + firstWeekday) % 7)) {
      outputs.push(departures[day]);
      stocks.push(stock);
    }
    stock -= departures[day];
  }
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const [mo, ms] = [mean(outputs), mean(stocks)];
  let cross = 0, varO = 0, varS = 0, serial = 0;
  for (let at = 0; at < outputs.length; at += 1) {
    cross += (outputs[at] - mo) * (stocks[at] - ms);
    varO += (outputs[at] - mo) ** 2;
    varS += (stocks[at] - ms) ** 2;
    if (at) serial += (outputs[at] - mo) * (outputs[at - 1] - mo);
  }
  const byOutput = Float64Array.from(outputs).sort();
  // Output on the fullest third of days against the emptiest: flat when capacity binds.
  const ranked = [...stocks.keys()].sort((a, b) => stocks[a] - stocks[b]);
  const third = Math.max(1, Math.floor(ranked.length / 3));
  const share = (days: number[]) => days.reduce((sum, at) => sum + outputs[at], 0) / Math.max(1, days.reduce((sum, at) => sum + stocks[at], 0));
  // Do items that arrive into a crowd take longer? Only queueing does that.
  const crowds = Float64Array.from(reached, (day) => stockAt[day]).sort();
  const typical = quantile(crowds, 0.5);
  const waited = [0, 0];
  const met = [0, 0];
  let overtaken = 0;
  let pairs = 0;
  for (let item = 0; item < reached.length; item += 1) {
    if (left[item] < 0) continue;
    const side = stockAt[reached[item]] > typical ? 1 : 0;
    waited[side] += left[item] - reached[item];
    met[side] += 1;
    for (let ahead = 3; ahead <= 17; ahead += 14) {
      const other = item + ahead;
      if (other >= reached.length || reached[other] === reached[item]) continue;
      pairs += 1;
      if (left[other] >= 0 && left[other] < left[item]) overtaken += 1;
    }
  }
  const crowding = Math.log1p(waited[1] / Math.max(1, met[1])) - Math.log1p(waited[0] / Math.max(1, met[0]));
  let early = 0;
  for (let day = 0; day < end / 2; day += 1) early += departures[day];
  return Float64Array.of(
    Math.log1p(quantile(sorted, 0.15)),
    Math.log1p(quantile(sorted, 0.5)),
    Math.log1p(quantile(sorted, 0.85)),
    closed / reached.length,
    early / Math.max(1, closed),
    Math.sqrt(varO / Math.max(1, outputs.length)) / Math.max(1e-6, mo),
    Math.log1p(quantile(byOutput, 0.75)),
    Math.log1p(quantile(byOutput, 0.95)),
    Math.log1p(byOutput.at(-1) ?? 0),
    varO && varS ? cross / Math.sqrt(varO * varS) : 0,
    varO ? serial / varO : 0,
    Math.log((share(ranked.slice(-third)) + 0.01) / (share(ranked.slice(0, third)) + 0.01)),
    crowding,
    pairs ? overtaken / pairs : 0,
  );
}

/**
 * Evenly spaced percentiles of the time items spend at a step, counting the ones that are still
 * there (Kaplan and Meier, 1958). Leaving them out would make every step look faster than it is.
 */
export function lifetimes({ reached, end }: StepRecord, left: Int32Array, knots = KNOTS) {
  const gone = new Float64Array(end + 1);
  const watched = new Float64Array(end + 1);
  for (let item = 0; item < reached.length; item += 1) {
    if (left[item] >= 0) gone[left[item] - reached[item]] += 1;
    watched[(left[item] >= 0 ? left[item] : end) - reached[item]] += 1;
  }
  const out = new Float64Array(knots);
  let atRisk = reached.length;
  let staying = 1;
  let knot = 0;
  let longest = 0;
  for (let days = 0; days <= end && knot < knots; days += 1) {
    if (gone[days]) {
      staying *= 1 - gone[days] / atRisk;
      longest = days;
      while (knot < knots && 1 - staying >= (knot + 0.5) / knots) out[knot++] = days;
    }
    atRisk -= watched[days];
  }
  return out.fill(longest, knot);
}

/** `rate` is what the step finishes on an open day, which turns busyness into capacity. */
type Prior = { low: number[]; high: number[]; rate: number };

/** Wide limits, in the units the search runs in. */
function priorFor(record: StepRecord, open: OpenDays): Prior {
  const { reached, left, end, firstWeekday } = record;
  const closed = left.reduce((count, day) => count + (day >= 0 ? 1 : 0), 0);
  let openCount = 0;
  for (let day = 0; day < end; day += 1) if (isOpen(open, (day + firstWeekday) % 7)) openCount += 1;
  const rate = Math.max(0.05, closed / Math.max(1, openCount));
  const gaps = Float64Array.from([...reached.keys()].filter((item) => left[item] >= 0), (item) => left[item] - reached[item]).sort();
  const slow = Math.max(1, quantile(gaps, 0.85));
  return {
    low: [0.1, 0, 0],
    high: [1.08, Math.log(Math.min(400, Math.max(3, rate * slow))), 1.8],
    rate,
  };
}

function toTraits(point: ArrayLike<number>, shape: ArrayLike<number>, rate: number): Traits {
  const away = fromShape(shape, 0.5);
  return {
    capacity: rate / point[0],
    hands: Math.max(1, Math.round(Math.exp(point[1]))),
    variation: point[2],
    away,
    awaySpread: Math.min(3, Math.max(0, Math.log((fromShape(shape, 0.84) + 0.1) / (away + 0.1)))),
    shape: Array.from(shape),
  };
}

/** Solve A x = b for several right-hand sides, A symmetric positive definite. */
function solve(matrix: Float64Array[], right: Float64Array[]) {
  const size = matrix.length;
  for (let pivot = 0; pivot < size; pivot += 1) {
    const root = Math.sqrt(Math.max(1e-12, matrix[pivot][pivot]));
    for (let row = pivot; row < size; row += 1) matrix[row][pivot] /= root;
    for (let row = pivot + 1; row < size; row += 1) {
      const factor = matrix[row][pivot];
      if (factor) for (let column = pivot + 1; column <= row; column += 1) matrix[row][column] -= factor * matrix[column][pivot];
    }
  }
  const width = right[0].length;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < width; column += 1) {
      let value = right[row][column];
      for (let before = 0; before < row; before += 1) value -= matrix[row][before] * right[before][column];
      right[row][column] = value / matrix[row][row];
    }
  }
  for (let row = size - 1; row >= 0; row -= 1) {
    for (let column = 0; column < width; column += 1) {
      let value = right[row][column];
      for (let after = row + 1; after < size; after += 1) value -= matrix[after][row] * right[after][column];
      right[row][column] = value / matrix[row][row];
    }
  }
  return right;
}

/** Ridge regression of parameters on summaries and their squares. */
function learn(inputs: Float64Array[], points: Float64Array[], weights: Float64Array) {
  const width = inputs[0].length;
  const centre = new Float64Array(width);
  const scale = new Float64Array(width);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  for (let column = 0; column < width; column += 1) {
    for (const [row, input] of inputs.entries()) centre[column] += (input[column] * weights[row]) / total;
    for (const [row, input] of inputs.entries()) scale[column] += ((input[column] - centre[column]) ** 2 * weights[row]) / total;
    scale[column] = Math.sqrt(scale[column]) || 1;
  }
  const features = (input: Float64Array) => {
    const out = new Float64Array(1 + width * 2);
    out[0] = 1;
    for (let column = 0; column < width; column += 1) {
      const z = Math.max(-5, Math.min(5, (input[column] - centre[column]) / scale[column]));
      out[1 + column] = z;
      out[1 + width + column] = z * z;
    }
    return out;
  };
  const size = 1 + width * 2;
  const gram = Array.from({ length: size }, () => new Float64Array(size));
  const target = Array.from({ length: size }, () => new Float64Array(SIZE));
  for (const [row, input] of inputs.entries()) {
    const x = features(input);
    for (let i = 0; i < size; i += 1) {
      const weighted = x[i] * weights[row];
      for (let j = 0; j <= i; j += 1) gram[i][j] += weighted * x[j];
      for (let j = 0; j < SIZE; j += 1) target[i][j] += weighted * points[row][j];
    }
  }
  for (let i = 1; i < size; i += 1) gram[i][i] += total * 0.004;
  gram[0][0] += 1e-9;
  const beta = solve(gram, target);
  const predict = (input: Float64Array) => {
    const x = features(input);
    return Float64Array.from({ length: SIZE }, (_, key) => x.reduce((sum, value, i) => sum + value * beta[i][key], 0));
  };
  return { predict };
}

export type Effort = { pilot: number; rounds: number; perRound: number; draws: number };
export const EFFORT: Effort = { pilot: 400, rounds: 2, perRound: 300, draws: 40 };

/** Yields its progress from 0 to 1, then returns what it found. */
export function* inferStep(record: StepRecord, seed: number, effort = EFFORT, open = inferOpenDays(record)): Generator<number, Inferred> {
  const random = stream(seed, 606);
  const prior = priorFor(record, open);
  const observed = summarise(record, record.left, open);
  const sims = effort.pilot + effort.rounds * effort.perRound;
  const out = new Int32Array(record.reached.length);
  const recorded = lifetimes(record, record.left);
  // Whatever the step's own queue and closed days don't explain is outside wait. Two rounds of
  // moving each percentile by its error settle it.
  const settle = (point: ArrayLike<number>, rounds = 2, goal = recorded) => {
    const shape = Float64Array.from(typical);
    for (let round = 0; round < rounds; round += 1) {
      const simulated = lifetimes(record, replayStep(record, open, toTraits(point, shape, prior.rate), random, out));
      let above = 0;
      for (let knot = 0; knot < KNOTS; knot += 1) {
        // Nobody waits outside for longer than the whole visit took.
        above = shape[knot] = Math.max(above, Math.min(goal[knot], shape[knot] + goal[knot] - simulated[knot]));
      }
    }
    return shape;
  };
  let typical = Float64Array.from(recorded);
  typical = settle([0.02, 0, 0], 4);
  let points: Float64Array[] = [];
  let inputs: Float64Array[] = [];
  let weights: number[] = [];
  let run = 0;
  const trial = (point: Float64Array, weight: number) => {
    points.push(point);
    inputs.push(summarise(record, replayStep(record, open, toTraits(point, settle(point), prior.rate), random, out), open));
    weights.push(weight);
    run += 1;
  };
  for (let sim = 0; sim < effort.pilot; sim += 1) {
    trial(Float64Array.from(prior.low, (low, key) => low + random() * (prior.high[key] - low)), 1);
    if (sim % 8 === 7) yield run / sims;
  }

  let kept: Float64Array[] = [];
  let keptWeights: number[] = [];
  const narrow = (share: number) => {
    const model = learn(inputs, points, Float64Array.from(weights));
    // A real record is never quite like a simulated one. Where it lies outside everything that was
    // simulated, the nearest simulated value stands in, or the regression would be guessing.
    const goal = model.predict(observed.map((value, column) => {
      const seen = Float64Array.from(inputs, (input) => input[column]).sort();
      return Math.min(quantile(seen, 0.98), Math.max(quantile(seen, 0.02), value));
    }));
    const guesses = inputs.map(model.predict);
    const spread = Float64Array.from({ length: SIZE }, (_, key) => {
      const values = guesses.map((guess) => guess[key]);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) || 1;
    });
    const distance = guesses.map((guess) => Math.sqrt(guess.reduce((sum, value, key) => sum + ((value - goal[key]) / spread[key]) ** 2, 0)));
    const order = [...distance.keys()].sort((a, b) => distance[a] - distance[b]).slice(0, Math.max(60, Math.round(distance.length * share)));
    const edge = distance[order.at(-1)!] || 1;
    // Move each kept point by the difference its summaries explain, then hold it inside the limits.
    kept = order.map((at) => points[at].map((value, key) => Math.min(prior.high[key], Math.max(prior.low[key], value + goal[key] - guesses[at][key]))));
    keptWeights = order.map((at) => weights[at] * (1 - (distance[at] / edge) ** 2));
  };

  for (let round = 0; round < effort.rounds; round += 1) {
    narrow(round ? 0.25 : 0.2);
    const total = keptWeights.reduce((sum, weight) => sum + weight, 0);
    const mean = Float64Array.from({ length: SIZE }, (_, key) => kept.reduce((sum, point, at) => sum + point[key] * keptWeights[at], 0) / total);
    const deviation = mean.map((middle, key) => Math.max((prior.high[key] - prior.low[key]) * 0.02, 1.7 * Math.sqrt(kept.reduce((sum, point, at) => sum + (point[key] - middle) ** 2 * keptWeights[at], 0) / total)));
    // Look again where the answer seems to be, and weight each look by how likely it was.
    points = [];
    inputs = [];
    weights = [];
    for (let sim = 0; sim < effort.perRound; sim += 1) {
      const point = new Float64Array(SIZE);
      let chance = 1;
      for (let key = 0; key < SIZE; key += 1) {
        const [low, high] = [prior.low[key], prior.high[key]];
        // One look in ten is anywhere at all, which keeps the weights bounded.
        do point[key] = random() < 0.1 ? low + random() * (high - low) : mean[key] + deviation[key] * normal(random);
        while (point[key] < low || point[key] > high);
        const z = (point[key] - mean[key]) / deviation[key];
        chance *= 0.1 / (high - low) + (0.9 * Math.exp(-0.5 * z * z)) / (deviation[key] * 2.5066);
      }
      trial(point, 1 / chance);
      if (sim % 8 === 7) yield run / sims;
    }
    // Capped, so that no handful of looks can speak for all of them.
    const most = 4 * [...weights].sort((a, b) => a - b)[weights.length >> 1];
    weights = weights.map((weight) => Math.min(weight, most) / most);
  }
  narrow(0.3);
  // On simulated records the ranges came out too narrow, holding the truth about eight times in
  // ten instead of nine. This stretch corrects it, and tests/infer.test.ts holds it to that.
  for (let key = 0; key < SIZE; key += 1) {
    const middle = quantile(Float64Array.from(kept, (point) => point[key]).sort(), 0.5);
    for (const point of kept) point[key] = Math.min(prior.high[key], Math.max(prior.low[key], middle + STRETCH * (point[key] - middle)));
  }

  // The record is one sample of what could have happened. Resampling its items for each draw puts
  // that luck into the outside wait, and so does not knowing the hour within a day.
  const redrawn = () => {
    const picks = Int32Array.from(record.reached, () => Math.floor(random() * record.reached.length)).sort();
    const goal = lifetimes({ ...record, reached: picks.map((item) => record.reached[item]) }, picks.map((item) => record.left[item]));
    const hour = random() - 0.5;
    return goal.map((value) => Math.max(0, value + hour));
  };

  // Systematic resampling: the draws carry the weights from here on.
  const draws: Traits[] = [];
  const total = keptWeights.reduce((sum, weight) => sum + weight, 0);
  const start = random();
  for (let slot = 0, at = 0, sum = keptWeights[0] / total; slot < effort.draws; slot += 1) {
    while (sum < (slot + start) / effort.draws && at < kept.length - 1) sum += keptWeights[(at += 1)] / total;
    draws.push(toTraits(kept[at], settle(kept[at], 4, redrawn()), prior.rate));
  }
  for (let at = draws.length - 1; at > 0; at -= 1) {
    const other = Math.floor(random() * (at + 1));
    [draws[at], draws[other]] = [draws[other], draws[at]];
  }

  const looks = draws.map((draw) => summarise(record, replayStep(record, open, draw, random, out), open));
  let misfit = 0;
  for (let column = 0; column < observed.length; column += 1) {
    const values = looks.map((look) => look[column]);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
    misfit = Math.max(misfit, Math.abs(observed[column] - mean) / Math.max(0.02, deviation));
  }
  return { open, draws, misfit, sims };
}

export function finish<Result>(work: Generator<unknown, Result>): Result {
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

/** The middle of the draws and the range that holds nine in ten of them. */
export function rangeOf(draws: Traits[], key: Exclude<keyof Traits, "shape">): { low: number; middle: number; high: number } {
  const sorted = Float64Array.from(draws, (draw) => draw[key]).sort();
  return { low: quantile(sorted, 0.05), middle: quantile(sorted, 0.5), high: quantile(sorted, 0.95) };
}

export const weeklyCapacity = (open: OpenDays, traits: Traits) => traits.capacity * openDaysPerWeek(open);
