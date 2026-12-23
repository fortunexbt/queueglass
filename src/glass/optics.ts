// The light under the glass. Parallel light is traced through the cross-section of a
// water-filled tube lying on the table, and where the rays land is counted. That count is the
// shadow and the caustic. Lengths are in tube radii, so one table fits every width.

export const GLASS = 1.47;
/** Water at 650, 532 and 450 nm, so caustic edges split into colour as they do on a table. */
export const WATER = [1.331, 1.335, 1.34] as const;
export const WALL = 0.045;
/** How far to each side of the tube's own shadow centre the profile reaches, in radii. */
export const REACH = 3;
export const PROFILE_SIZE = 512;

type Vector = readonly [across: number, up: number];

function refract([dx, dy]: Vector, [nx, ny]: Vector, ratio: number): Vector | null {
  // The normal faces the incoming ray.
  const cos = -(dx * nx + dy * ny);
  const under = 1 - ratio * ratio * (1 - cos * cos);
  if (under < 0) return null;
  const along = ratio * cos - Math.sqrt(under);
  return [ratio * dx + along * nx, ratio * dy + along * ny];
}

/** Distance along the ray to a circle of the given radius: the near or the far crossing. */
function toCircle([x, y]: Vector, [dx, dy]: Vector, radius: number, far: boolean) {
  const middle = x * dx + y * dy;
  const under = middle * middle - (x * x + y * y - radius * radius);
  if (under < 0) return null;
  const distance = -middle + (far ? 1 : -1) * Math.sqrt(under);
  return distance > 1e-9 ? distance : null;
}

const move = ([x, y]: Vector, [dx, dy]: Vector, distance: number): Vector => [x + dx * distance, y + dy * distance];
const outward = ([x, y]: Vector, radius: number, sign: number): Vector => [(sign * x) / radius, (sign * y) / radius];

/**
 * Where a ray meets the table after the tube, or null if it never leaves the glass.
 * `offset` is its distance from the tube's axis, measured square to the light.
 */
export function landing(offset: number, tilt: number, core: number, height = 1, wall = WALL): number | null {
  let ray: Vector = [Math.sin(tilt), -Math.cos(tilt)];
  let at: Vector = [offset * Math.cos(tilt), offset * Math.sin(tilt)];
  at = move(at, ray, -4);
  const drop = (from: Vector, direction: Vector) => (direction[1] < -1e-6 ? from[0] + (direction[0] * (from[1] + height)) / -direction[1] : null);
  const enter = toCircle(at, ray, 1, false);
  if (enter === null) return drop(at, ray);
  at = move(at, ray, enter);
  let bent = refract(ray, outward(at, 1, 1), 1 / GLASS);
  if (!bent) return null;
  ray = bent;
  const inner = toCircle(at, ray, 1 - wall, false);
  if (inner !== null) {
    at = move(at, ray, inner);
    bent = refract(ray, outward(at, 1 - wall, 1), GLASS / core);
    if (!bent) return null;
    ray = bent;
    at = move(at, ray, toCircle(at, ray, 1 - wall, true) ?? 0);
    bent = refract(ray, outward(at, 1 - wall, -1), core / GLASS);
    if (!bent) return null;
    ray = bent;
  }
  at = move(at, ray, toCircle(at, ray, 1, true) ?? 0);
  bent = refract(ray, outward(at, 1, -1), GLASS);
  return bent ? drop(at, bent) : null;
}

/** Light reaching the table across the shadow, as RGB, where 1 is a table with nothing on it. */
export function causticProfile(tilt: number, height = 1, rays = 24_000): Float32Array {
  const profile = new Float32Array(PROFILE_SIZE * 3);
  const centre = height * Math.tan(tilt);
  const width = (2 * REACH) / PROFILE_SIZE;
  const span = (REACH + 1) * 2;
  for (const [channel, core] of WATER.entries()) {
    const bins = new Float64Array(PROFILE_SIZE);
    for (let ray = 0; ray < rays; ray += 1) {
      const offset = ((ray + 0.5) / rays - 0.5) * span * Math.cos(tilt);
      const across = landing(offset, tilt, core, height);
      if (across === null) continue;
      const bin = Math.floor((across - centre + REACH) / width);
      if (bin >= 0 && bin < PROFILE_SIZE) bins[bin] += span / rays / width;
    }
    // The lamp is a disc, not a point, which softens every edge a little.
    for (let bin = 0; bin < PROFILE_SIZE; bin += 1) {
      let sum = 0;
      let weight = 0;
      for (let near = -7; near <= 7; near += 1) {
        const share = Math.exp(-(near * near) / 14);
        sum += bins[Math.min(PROFILE_SIZE - 1, Math.max(0, bin + near))] * share;
        weight += share;
      }
      profile[bin * 3 + channel] = sum / weight;
    }
  }
  return profile;
}

// Colour. One dye at rising concentration, by Beer and Lambert: the longer an item has
// waited, the more dye. The shader uses the same two lines.
export const ABSORB = [0.1, 0.72, 2.5] as const;
export const concentration = (wait: number) => 0.32 + 3.6 * Math.min(1.15, Math.max(0, wait));

/** The dye as a CSS colour. `wait` is 0 for just arrived and 1 for the slowest items. */
export function dye(wait: number, path = 1) {
  const c = concentration(wait) * path;
  const channel = (absorb: number) => Math.round(255 * Math.exp(-absorb * c) ** (1 / 2.2));
  return `rgb(${ABSORB.map(channel).join(" ")})`;
}
