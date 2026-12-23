// Seeded random numbers. Every (replication, step) pair gets its own stream, and every item
// takes its draw from that stream whether or not it visits the step. Two versions of a line
// therefore see the same easy jobs and the same hard jobs, so the difference between them is
// the change and not the luck (common random numbers).

export type Random = () => number;

function mix(value: number) {
  let z = (value + 0x9e3779b9) | 0;
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
  return (z ^ (z >>> 15)) >>> 0;
}

/** sfc32, seeded from any number of integers. Returns values in (0, 1). */
export function stream(...keys: number[]): Random {
  let seed = 0x5eed;
  for (const key of keys) seed = mix(seed ^ mix(key));
  let a = mix(seed + 1);
  let b = mix(seed + 2);
  let c = mix(seed + 3);
  let counter = 1;
  const next = () => {
    const t = (((a + b) | 0) + counter) | 0;
    counter = (counter + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return ((t >>> 0) + 0.5) / 4294967296;
  };
  for (let index = 0; index < 12; index += 1) next();
  return next;
}

export function normal(random: Random) {
  return Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
}

/**
 * Job sizes with mean 1 and the given coefficient of variation: 0 is every job the same, 1 is
 * exponential. Gamma, by Marsaglia and Tsang (2000). `lump` jobs added together stay gamma.
 */
export function jobSizes(random: Random, cv: number, count: number, lump = 1): Float64Array {
  const sizes = new Float64Array(count);
  if (cv <= 0) return sizes.fill(1);
  const shape = lump / (cv * cv);
  if (shape === 1) {
    for (let index = 0; index < count; index += 1) sizes[index] = -Math.log(random());
    return sizes;
  }
  const boosted = shape < 1 ? shape + 1 : shape;
  const d = boosted - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let index = 0; index < count; index += 1) {
    let value = 0;
    for (;;) {
      const x = normal(random);
      const v = (1 + c * x) ** 3;
      if (v > 0 && Math.log(random()) < 0.5 * x * x + d - d * v + d * Math.log(v)) {
        value = d * v;
        break;
      }
    }
    if (shape < 1) value *= random() ** (1 / shape);
    sizes[index] = value / shape;
  }
  return sizes;
}

/** The share of a standard normal below `z` (Abramowitz and Stegun 7.1.26). */
export function normalShare(z: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) * Math.SQRT1_2);
  const tail = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp((-z * z) / 2);
  return z > 0 ? 1 - tail / 2 : tail / 2;
}

/** Read a value off evenly spaced percentiles, straight lines between them. */
export function fromShape(shape: ArrayLike<number>, share: number) {
  const at = Math.min(shape.length - 1, Math.max(0, share * shape.length - 0.5));
  const below = Math.floor(at);
  const above = Math.min(shape.length - 1, below + 1);
  return shape[below] + (shape[above] - shape[below]) * (at - below);
}
