// The beads. Which vessel a bead is in, and when it may leave, comes from the run and nothing
// else. This file only decides how a crowd of them gets there: position-based dynamics with a
// uniform grid, walls from the apparatus, and a gate at each neck that opens for one bead at
// a time as the run says an item moved on. A bead out of anyone's hands hovers in the bulb. One
// that is in line sinks to the gate and packs there.
import { type Apparatus, WALL_UNITS, armLength, armPoint, radiusAt } from "./geometry.ts";
import { type Flow, movesUntil } from "./flow.ts";

const DRIFT = 330;
const ITERATIONS = 3;
/** u, v, waited (0 to 1), depth: what the renderer reads for each bead. */
export const STRIDE = 4;

export class Grains {
  size: number;
  perItem: number;
  count = 0;
  /** How fast things moved in the last step, to know when nothing is happening. */
  energy = 1;
  readonly data: Float32Array;
  private u: Float32Array;
  private v: Float32Array;
  private pu: Float32Array;
  private pv: Float32Array;
  private vu: Float32Array;
  private vv: Float32Array;
  /** The phase this bead is in (see flow.ts), or `2 × steps` once it is on its way out. */
  private stage: Uint8Array;
  private item: Uint32Array;
  private tint: Float32Array;
  private depth: Float32Array;
  /** Side arm being travelled, or -1. `along` is the distance along it, or else the next step to pass. */
  private arm: Int8Array;
  private along: Float32Array;
  /** Which phase each item is in, as far as the beads have been told. */
  private at: Int16Array;
  private move = 0;
  private time = 0;
  private heads = new Int32Array(0);
  private next: Int32Array;
  private apparatus: Apparatus;
  private flow: Flow;
  private patience: number;
  private room: number;

  constructor(apparatus: Apparatus, flow: Flow, options: { size: number; perItem: number; patience: number; room?: number }) {
    this.apparatus = apparatus;
    this.flow = flow;
    this.size = options.size;
    this.perItem = options.perItem;
    this.patience = options.patience;
    this.room = options.room ?? 4200;
    const { room } = this;
    this.data = new Float32Array(room * STRIDE);
    [this.u, this.v, this.pu, this.pv, this.vu, this.vv, this.tint, this.depth, this.along] = Array.from({ length: 9 }, () => new Float32Array(room));
    this.stage = new Uint8Array(room);
    this.item = new Uint32Array(room);
    this.arm = new Int8Array(room);
    this.next = new Int32Array(room);
    this.at = new Int16Array(flow.count).fill(-1);
  }

  /** Swap in a re-run line or a reshaped neck without disturbing beads that can stay put. */
  update(apparatus: Apparatus, flow: Flow, time: number) {
    this.apparatus = apparatus;
    if (flow !== this.flow) {
      this.flow = flow;
      this.at = new Int16Array(flow.count).fill(-1);
      this.reconcile(time);
    }
    this.energy = 1;
  }

  private stagesAt(time: number) {
    const { flow } = this;
    const at = new Int16Array(flow.count).fill(-1);
    const until = movesUntil(flow, time);
    for (let move = 0; move < until; move += 1) at[flow.items[move]] = flow.to[move];
    this.move = until;
    this.time = time;
    return at;
  }

  /** Put every bead where the run says it is, packed against its gate, and let it settle. */
  seek(time: number) {
    this.at = this.stagesAt(time);
    this.count = 0;
    this.fill();
    for (let step = 0; step < 50; step += 1) this.relax(1 / 60, 0.25);
    this.vu.fill(0);
    this.vv.fill(0);
    this.write();
    this.energy = 1;
  }

  /** The run changed under us: keep beads whose vessel still needs them, move the rest. */
  private reconcile(time: number) {
    const out = this.flow.steps * 2;
    this.at = this.stagesAt(time);
    const wanted = Array.from({ length: out }, () => [] as number[]);
    for (let item = 0; item < this.flow.count; item += 1) if (this.at[item] >= 0 && this.at[item] < out) for (let copy = 0; copy < this.perItem; copy += 1) wanted[this.at[item]].push(item);
    const spare: number[] = [];
    for (let bead = 0; bead < this.count; bead += 1) {
      const stage = this.stage[bead];
      if (stage >= out) continue;
      const item = wanted[stage].pop();
      if (item === undefined) spare.push(bead);
      else this.item[bead] = item;
    }
    // Spare beads move on to a later vessel that is short, or run out of the line.
    for (const bead of spare) {
      let stage = this.stage[bead];
      const from = stage;
      while (stage < out && (stage === from || !wanted[stage].length)) stage += 1;
      this.stage[bead] = stage;
      const item = stage < out ? wanted[stage].pop() : undefined;
      if (item !== undefined) this.item[bead] = item;
    }
    this.fill(wanted);
  }

  /** Lay waiting beads out behind each gate on a hexagonal lattice, oldest nearest the gate. */
  private fill(wanted?: number[][]) {
    const { count } = this.flow;
    const out = this.flow.steps * 2;
    if (!wanted) {
      wanted = Array.from({ length: out }, () => [] as number[]);
      for (let item = 0; item < count; item += 1) if (this.at[item] >= 0 && this.at[item] < out) for (let copy = 0; copy < this.perItem; copy += 1) wanted[this.at[item]].push(item);
    }
    for (const [stage, items] of wanted.entries()) {
      if (stage % 2 === 0) {
        for (const item of items) {
          const bead = this.add(0, 0, stage, item);
          if (bead >= 0) [this.u[bead], this.v[bead]] = this.hover(bead);
        }
        continue;
      }
      const vessel = this.apparatus.vessels[stage >> 1];
      const pitch = this.size * 2.02;
      let u = this.gateAt(stage);
      let row = 0;
      let next = 0;
      while (next < items.length && u > -400) {
        const reach = Math.max(0, radiusAt(this.apparatus, u) - WALL_UNITS - this.size);
        const across = Math.floor(reach / pitch);
        for (let slot = -across; slot <= across && next < items.length; slot += 1) {
          const v = slot * pitch + (row % 2 ? this.size : 0);
          if (Math.abs(v) <= reach || across === 0) this.add(u, across === 0 ? 0 : v, stage, items[next++]);
        }
        u -= pitch * 0.87;
        row += 1;
        if (u < vessel.from - 30 && stage > 1) break;
      }
    }
  }

  /** Where a bead out of anyone's hands drifts to: its own spot in the bulb, on a slow wander. */
  private hover(bead: number): [number, number] {
    const { from, to, radius } = this.apparatus.vessels[this.stage[bead] >> 1];
    // Low-discrepancy, so a crowd spreads out without having to push itself apart.
    const across = ((bead * 0.7548776662) % 1) * 2 - 1;
    const along = (bead * 0.5698402909) % 1;
    const phase = bead * 2.399 + this.time * 1.7;
    return [from + (to - from) * (0.1 + 0.52 * along) + Math.sin(phase) * 5, across * (radius - WALL_UNITS - this.size) * 0.94 + Math.cos(phase * 0.8) * 4];
  }

  private gateAt(stage: number) {
    const vessel = this.apparatus.vessels[stage >> 1];
    return vessel ? vessel.gate - vessel.plug - 1 : Infinity;
  }

  private add(u: number, v: number, stage: number, item: number) {
    if (this.count >= this.room) return -1;
    const bead = this.count++;
    this.u[bead] = this.pu[bead] = u;
    this.v[bead] = this.pv[bead] = v;
    this.vu[bead] = this.vv[bead] = 0;
    this.stage[bead] = stage;
    this.item[bead] = item;
    this.arm[bead] = -1;
    this.along[bead] = stage >> 1;
    this.depth[bead] = Math.random();
    this.tint[bead] = this.waited(item);
    return bead;
  }

  private remove(bead: number) {
    const last = --this.count;
    for (const list of [this.u, this.v, this.pu, this.pv, this.vu, this.vv, this.tint, this.depth, this.along, this.stage, this.item, this.arm]) list[bead] = list[last];
  }

  private waited(item: number) {
    return Math.max(0, this.time - this.flow.arrive[item]) / this.patience;
  }

  /** Move the clock to `time` and pass on every item the run moved since. */
  advance(time: number) {
    const { flow, perItem } = this;
    if (time < this.time) return this.seek(time);
    this.time = time;
    while (this.move < flow.times.length && flow.times[this.move] <= time) {
      const item = flow.items[this.move];
      const to = flow.to[this.move];
      const from = this.at[item];
      this.at[item] = to;
      this.move += 1;
      for (let copy = 0; copy < perItem; copy += 1) {
        if (from < 0) {
          // New work comes in through the inlet, spaced so it doesn't start on top of itself.
          let u = -8 - this.size;
          for (let bead = Math.max(0, this.count - 400); bead < this.count; bead += 1) if (this.u[bead] < 0) u = Math.min(u, this.u[bead] - this.size * 1.3);
          const bead = this.add(u, (Math.random() - 0.5) * 12, 0, item);
          if (bead >= 0) this.route(bead, 0, to);
        } else this.release(from, to, item);
      }
    }
  }

  /** The bead nearest the gate leaves, and takes the departing item's identity with it. One that joins the queue goes itself. */
  private release(from: number, to: number, item: number) {
    let chosen = -1;
    let own = -1;
    for (let bead = 0; bead < this.count; bead += 1) {
      if (this.stage[bead] !== from) continue;
      if (this.item[bead] === item) own = bead;
      if (chosen < 0 || (this.arm[bead] < 0 && this.u[bead] > this.u[chosen])) chosen = bead;
    }
    if (to >> 1 === from >> 1) {
      if (own >= 0 || chosen >= 0) this.stage[own >= 0 ? own : chosen] = to;
      return;
    }
    if (chosen < 0) return;
    if (own >= 0 && own !== chosen) this.item[own] = this.item[chosen];
    this.item[chosen] = item;
    this.route(chosen, (from >> 1) + 1, to);
  }

  private route(bead: number, first: number, to: number) {
    this.stage[bead] = to;
    this.along[bead] = first;
  }

  /** One frame of motion, `pace` times normal speed. */
  step(dt: number, pace = 1) {
    const slices = dt > 1 / 90 ? 2 : 1;
    for (let slice = 0; slice < slices; slice += 1) this.relax(dt / slices, pace);
    for (let bead = this.count - 1; bead >= 0; bead -= 1) if (this.u[bead] > this.apparatus.length + 20) this.remove(bead);
    const blend = 1 - Math.exp(-dt * 5);
    for (let bead = 0; bead < this.count; bead += 1) this.tint[bead] += (this.waited(this.item[bead]) - this.tint[bead]) * blend;
    this.write();
  }

  private relax(dt: number, pace: number) {
    const { apparatus, count, size, u, v, pu, pv, vu, vv, stage, arm, along } = this;
    const { vessels } = apparatus;
    const speed = DRIFT * Math.min(4, Math.max(0.6, pace));
    const pull = 1 - Math.exp(-dt * 9);
    let energy = 0;
    for (let bead = 0; bead < count; bead += 1) {
      pu[bead] = u[bead];
      pv[bead] = v[bead];
      if (arm[bead] >= 0) {
        const path = vessels[arm[bead]].arm!;
        along[bead] += speed * dt;
        const end = armLength(path);
        if (along[bead] >= end) {
          const passed = arm[bead];
          arm[bead] = -1;
          along[bead] = passed + 1;
          u[bead] = path.to;
          v[bead] = -this.size * 0.5;
        } else [u[bead], v[bead]] = armPoint(path, along[bead]);
        energy += 1;
        continue;
      }
      // Work that skips the vessel ahead turns into its side arm.
      const ahead = along[bead];
      const home = stage[bead] >> 1;
      if (ahead < home && ahead < vessels.length) {
        const path = vessels[ahead].arm;
        if (path && u[bead] >= path.from - 4) {
          arm[bead] = ahead;
          along[bead] = Math.max(0, -v[bead]);
          continue;
        }
      }
      const wide = radiusAt(apparatus, u[bead]);
      const narrowing = radiusAt(apparatus, u[bead] + 26) / Math.max(1, wide);
      const slack = narrowing < 1 ? (v[bead] * (narrowing - 1)) / 26 : (Math.sin(bead * 12.9898) * wide * 0.5 - v[bead]) * 0.004;
      // Hovering starts once the bead is inside its own bulb.
      if (stage[bead] % 2 === 0 && home < vessels.length && u[bead] > vessels[home].from) {
        const [toU, toV] = this.hover(bead);
        vu[bead] += (Math.max(-90, Math.min(speed, (toU - u[bead]) * 2.2)) - vu[bead]) * pull;
        vv[bead] += (Math.max(-90, Math.min(90, (toV - v[bead]) * 2.2)) - vv[bead]) * pull;
      } else {
        vu[bead] += (speed - vu[bead]) * pull;
        vv[bead] += (speed * slack * 2.4 - vv[bead]) * pull;
      }
      u[bead] += vu[bead] * dt;
      v[bead] += vv[bead] * dt;
    }

    const cell = size * 2;
    const back = 420;
    const columns = Math.ceil((apparatus.length + back + 60) / cell) + 2;
    const rows = 2 * Math.ceil(170 / cell) + 2;
    if (this.heads.length !== columns * rows) this.heads = new Int32Array(columns * rows);
    const { heads, next } = this;
    const column = (value: number) => Math.min(columns - 1, Math.max(0, Math.floor((value + back) / cell)));
    const row = (value: number) => Math.min(rows - 1, Math.max(0, Math.floor(value / cell) + (rows >> 1)));
    heads.fill(-1);
    for (let bead = 0; bead < count; bead += 1) {
      if (arm[bead] >= 0) continue;
      const slot = column(u[bead]) * rows + row(v[bead]);
      next[bead] = heads[slot];
      heads[slot] = bead;
    }
    const reach = cell * cell;
    for (let pass = 0; pass < ITERATIONS; pass += 1) {
      for (let bead = 0; bead < count; bead += 1) {
        if (arm[bead] >= 0) continue;
        const [cu, cv] = [column(u[bead]), row(v[bead])];
        for (let nu = Math.max(0, cu - 1); nu <= Math.min(columns - 1, cu + 1); nu += 1) {
          for (let nv = Math.max(0, cv - 1); nv <= Math.min(rows - 1, cv + 1); nv += 1) {
            for (let other = heads[nu * rows + nv]; other >= 0; other = next[other]) {
              // Waiting beads sink past the drifting ones: they are at different depths.
              if (other <= bead || (stage[other] ^ stage[bead]) & 1) continue;
              const du = u[bead] - u[other];
              const dv = v[bead] - v[other];
              const square = du * du + dv * dv;
              if (square >= reach) continue;
              const distance = Math.sqrt(square) || 1e-3;
              const push = ((cell - distance) / distance) * 0.48;
              u[bead] += du * push;
              v[bead] += (dv || 1e-3) * push;
              u[other] -= du * push;
              v[other] -= dv * push;
            }
          }
        }
        this.contain(bead);
      }
    }
    for (let bead = 0; bead < count; bead += 1) {
      if (arm[bead] >= 0) continue;
      const du = u[bead] - pu[bead];
      const dv = v[bead] - pv[bead];
      // Below a twentieth of a unit it is solver noise: hold still, so a packed bed looks packed.
      if (du * du + dv * dv < 0.0036) {
        u[bead] = pu[bead];
        v[bead] = pv[bead];
        vu[bead] = vv[bead] = 0;
        continue;
      }
      vu[bead] = Math.max(-600, Math.min(1400, du / dt));
      vv[bead] = Math.max(-600, Math.min(600, dv / dt));
      energy += du * du + dv * dv;
    }
    this.energy = count ? energy / count : 0;
  }

  private contain(bead: number) {
    const { apparatus, u, v, stage } = this;
    const gate = this.gateAt(stage[bead]);
    if (u[bead] > gate) u[bead] = gate;
    const at = Math.min(apparatus.slope.length - 1, Math.max(0, Math.round(u[bead])));
    const room = Math.max(0.5, radiusAt(apparatus, u[bead]) - WALL_UNITS - this.size);
    const over = Math.abs(v[bead]) - room;
    if (over <= 0) return;
    const slope = apparatus.slope[at];
    const steep = 1 + slope * slope;
    const side = Math.sign(v[bead]) || 1;
    v[bead] -= (side * over) / steep;
    // A steep shoulder also pushes back along the tube, but never through a gate.
    u[bead] = Math.min(gate, u[bead] + (slope * over) / steep);
    const left = Math.max(0.5, radiusAt(apparatus, u[bead]) - WALL_UNITS - this.size);
    if (Math.abs(v[bead]) > left) v[bead] = side * left;
  }

  private write() {
    const { data, u, v, tint, depth, stage, count } = this;
    for (let bead = 0, at = 0; bead < count; bead += 1, at += STRIDE) {
      data[at] = u[bead];
      data[at + 1] = v[bead];
      data[at + 2] = tint[bead];
      // Above 1, the shader draws the bead hollow.
      data[at + 3] = depth[bead] + (stage[bead] % 2 === 0 && stage[bead] < this.flow.steps * 2 ? 2 : 0);
    }
  }

  /** Beads per phase, for the tests. */
  held() {
    const held = new Array<number>(this.flow.steps * 2 + 1).fill(0);
    for (let bead = 0; bead < this.count; bead += 1) held[this.stage[bead]] += 1;
    return held;
  }
}

/** Bead size, and beads per item or items per bead, that make the fullest moment fill its vessel. */
export function beadScale(apparatus: Apparatus, peaks: number[]) {
  const across = apparatus.orientation === "across";
  const smallest = across ? 3.8 : 3;
  let size = across ? 5.6 : 4.4;
  let perItem = 6;
  let every = 1;
  const fits = () =>
    peaks.every((items, step) => {
      const { from, to, radius } = apparatus.vessels[step];
      return ((items * perItem) / every) * size * size * 3.46 < (to - from) * radius * 2 * 0.6;
    }) && (peaks.reduce((sum, items) => sum + items, 0) * perItem) / every < 2400;
  while (perItem > 2 && !fits()) perItem -= 1;
  while (size > smallest && !fits()) size -= 0.2;
  while (perItem > 1 && !fits()) perItem -= 1;
  while (!fits()) every += 1;
  return { size, perItem, every };
}
