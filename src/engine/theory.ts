// Exact results from queueing theory. The tests hold the simulation to them, and the page
// prints the same comparison.

/** Erlang C: the chance that an arrival has to wait, with `load` = arrival rate / service rate. */
export function erlangC(load: number, servers: number) {
  let blocking = 1;
  for (let count = 1; count <= servers; count += 1) blocking = (load * blocking) / (count + load * blocking);
  return blocking / (1 - (load / servers) * (1 - blocking));
}

/** M/M/c mean wait before service starts. With one server this is the M/M/1 result. */
export function meanWait(arrivalRate: number, serviceRate: number, servers: number) {
  return erlangC(arrivalRate / serviceRate, servers) / (servers * serviceRate - arrivalRate);
}

/** M/M/1 time in system is exponential, so its percentiles are exact. */
export function timeInSystemPercentile(arrivalRate: number, serviceRate: number, share: number) {
  return -Math.log(1 - share) / (serviceRate - arrivalRate);
}

/** Pollaczek–Khinchine: mean wait with one server and any job-size variation. */
export function meanWaitGeneral(arrivalRate: number, serviceRate: number, variation: number) {
  const load = arrivalRate / serviceRate;
  return (load / (1 - load)) * ((1 + variation * variation) / 2) / serviceRate;
}

/**
 * Throughput of two exponential steps that never run out of work, when at most `limit` items
 * fit at the second. A birth and death chain on the items there, plus one held upstream.
 */
export function limitedThroughput(first: number, second: number, limit: number) {
  const ratio = first / second;
  let sum = 0;
  for (let count = 0; count <= limit + 1; count += 1) sum += ratio ** count;
  return second * (1 - 1 / sum);
}
