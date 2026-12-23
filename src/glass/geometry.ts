// The shape of the apparatus: one vessel per step, joined by necks. `u` runs along the flow
// and `v` across it, both in design units. Wide screens lay it out left to right and phones
// top to bottom, so nothing past this file knows which way the flow runs.

export type Orientation = "across" | "down";
export type Vessel = {
  from: number;
  to: number;
  radius: number;
  /** Where the stopcock sits, and the neck's half-width there. */
  gate: number;
  neck: number;
  /** Radius of the stopcock's plug. */
  plug: number;
  /** The side arm that carries items past this step, or null when none skip it. */
  arm: { from: number; to: number; reach: number } | null;
};
export type Apparatus = {
  orientation: Orientation;
  width: number;
  height: number;
  length: number;
  /** Position of the axis across the flow. */
  axis: number;
  vessels: Vessel[];
  /** Outer radius and its slope, sampled once per unit of `u`. */
  radius: Float32Array;
  slope: Float32Array;
};

export const WALL_UNITS = 3.4;
export const ARM_RADIUS = 7.5;
export const ARM_CORNER = 22;
export const INLET = 15;
export const NECK_RANGE = [8, 44] as const;

export function stageSize(steps: number, orientation: Orientation) {
  return orientation === "across" ? { width: 1440, height: 372 } : { width: 390, height: steps * 162 + 34 };
}

const smooth = (value: number) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** `necks` are half-widths in design units, `skipped` says which steps need a side arm. */
export function buildApparatus(orientation: Orientation, necks: number[], skipped: boolean[]): Apparatus {
  const steps = necks.length;
  const { width, height } = stageSize(steps, orientation);
  const across = orientation === "across";
  const length = across ? width : height;
  const lead = across ? 64 : 14;
  const cell = (length - lead * (across ? 1.4 : 2)) / steps;
  const bulb = across ? Math.min(116, cell * 0.36) : 70;
  const vessels = necks.map((neck, index): Vessel => {
    const start = lead + cell * index;
    return {
      from: start + cell * 0.09,
      to: start + cell * 0.79,
      radius: bulb,
      gate: start + cell * 0.865,
      neck: Math.min(neck, bulb * 0.42),
      plug: Math.min(neck, bulb * 0.42) + Math.min(12, cell * 0.05),
      arm: skipped[index] ? { from: start + cell * 0.012, to: start + cell * 0.992, reach: bulb + (across ? 32 : 20) } : null,
    };
  });
  const samples = Math.ceil(length) + 1;
  const radius = new Float32Array(samples);
  const slope = new Float32Array(samples);
  for (let u = 0; u < samples; u += 1) {
    let at = INLET;
    for (const [index, vessel] of vessels.entries()) {
      const before = index ? vessels[index - 1].neck : INLET;
      const shoulder = cell * 0.17;
      const taper = cell * 0.3;
      if (u < vessel.from) break;
      if (u < vessel.from + shoulder) at = before + (vessel.radius - before) * smooth((u - vessel.from) / shoulder);
      else if (u < vessel.to - taper) at = vessel.radius;
      else at = vessel.neck + (vessel.radius - vessel.neck) * (1 - smooth((u - vessel.to + taper) / taper));
    }
    radius[u] = at;
  }
  for (let u = 0; u < samples; u += 1) slope[u] = (radius[Math.min(samples - 1, u + 1)] - radius[Math.max(0, u - 1)]) / 2;
  return { orientation, width, height, length, axis: across ? height * 0.565 : 114, vessels, radius, slope };
}

export function radiusAt({ radius }: Apparatus, u: number) {
  const at = Math.min(radius.length - 1.001, Math.max(0, u));
  const index = Math.floor(at);
  return radius[index] + (radius[index + 1] - radius[index]) * (at - index);
}

/** Length of a side arm's centre line, and the point a distance along it. */
export function armLength({ from, to, reach }: NonNullable<Vessel["arm"]>) {
  return 2 * (reach - ARM_CORNER) + (to - from - 2 * ARM_CORNER) + Math.PI * ARM_CORNER;
}
export function armPoint(arm: NonNullable<Vessel["arm"]>, distance: number): [u: number, v: number] {
  const { from, to, reach } = arm;
  const rise = reach - ARM_CORNER;
  const quarter = (Math.PI * ARM_CORNER) / 2;
  const run = to - from - 2 * ARM_CORNER;
  let left = distance;
  if (left < rise) return [from, -left];
  left -= rise;
  if (left < quarter) {
    const angle = left / ARM_CORNER;
    return [from + ARM_CORNER * (1 - Math.cos(angle)), -(rise + ARM_CORNER * Math.sin(angle))];
  }
  left -= quarter;
  if (left < run) return [from + ARM_CORNER + left, -reach];
  left -= run;
  if (left < quarter) {
    const angle = left / ARM_CORNER;
    return [to - ARM_CORNER * (1 - Math.sin(angle)), -(rise + ARM_CORNER * Math.cos(angle))];
  }
  return [to, -Math.max(0, rise - (left - quarter))];
}

/** Design units to the drawing's own x and y. */
export const place = ({ orientation, axis }: Apparatus, u: number, v: number): [x: number, y: number] => (orientation === "across" ? [u, axis + v] : [axis + v, u]);
