import { DAY_NAMES, calendar, isOpen } from "../engine/calendar.ts";
import { type Belief, possible } from "../engine/belief.ts";
import { type Line } from "../engine/line.ts";
import { firstWeekday, simulate } from "../engine/simulate.ts";
import { number, openDaysText, perUnit } from "../engine/words.ts";
import { type Counts, buildFlow } from "../glass/flow.ts";
import { type Orientation, NECK_RANGE, buildApparatus, place, stageSize } from "../glass/geometry.ts";
import { Grains, beadScale } from "../glass/grains.ts";
import { capacityOf, demands, neckOf } from "../glass/necks.ts";
import { type Gate, GlassRenderer } from "../glass/renderer.ts";
import { arrange, button, el, remember, rows, say, set, svg } from "./dom.ts";

export type Clock = { time: number; playing: boolean; pace: number };
/** Seconds of watching per day of work, at normal pace. */
const DAY_SECONDS = 2.6;
const GRIP = (neck: number, plug: number) => plug + 16 + neck * 1.4;

type Shown = {
  line: Line;
  belief: Belief | null;
  /** The line as it was loaded, which fixes the scale of every neck. */
  original: Line;
  orientation: Orientation;
  /** Days waited at which a bead is fully dark. */
  patience: number;
  /** Fullest each vessel gets in the original run. */
  peaks: number[];
  counts: Counts;
  day: number;
  end: number;
  still: boolean;
  poster: boolean;
};
type Vessel = ReturnType<typeof buildApparatus>["vessels"][number];
type Does = {
  day: (day: number) => void;
  end: () => void;
  capacity: (step: number, capacity: number, settled: boolean) => void;
  openDays: (step: number, weekday: number) => void;
};

declare global {
  interface Window {
    /** For the browser test and the poster script: what is drawn, and the cost of drawing it. */
    queueglass?: { beads: () => number; held: () => number[]; time: () => number; work: () => number; seek: (time: number) => void };
  }
}

export function stage(clock: Clock, does: Does) {
  const canvas = el("canvas", { "aria-hidden": "true" });
  const cover = el("div", { class: "poster", "aria-hidden": "true" });
  const note = el("p", { class: "stage-note" }, "This browser can’t draw the glass, which needs WebGL2. Every number on the page still works.");
  const marks = svg("svg", { class: "marks", "aria-hidden": "true" });
  const labels = el("ol", { class: "labels" });
  const node = el("div", { class: "stage", "data-state": "waiting" });
  let state: "waiting" | "live" | "failed" = "waiting";

  /** Everything the drawing loop and the drags read, worked out again only when the line moves. */
  function workOut(shown: Shown) {
    const { line, belief, original, orientation, peaks } = shown;
    const demand = memo.demand([original], () => demands(original));
    const apparatus = memo.apparatus([orientation, line, demand], () =>
      buildApparatus(
        orientation,
        line.steps.map((_, step) => neckOf(line, step, demand[step] ?? 1)),
        line.steps.map((step) => step.visits < 1),
      ),
    );
    const scale = memo.scale([orientation, original, peaks], () => beadScale(buildApparatus(orientation, original.steps.map(() => 16), original.steps.map(() => false)), peaks));
    const flow = memo.flow([line, belief, scale.every], () => buildFlow(line, simulate(possible(line, belief, 1), 1), scale.every));
    const calendars = memo.calendars([line], () => line.steps.map((step) => calendar(step.open, firstWeekday(line))));
    return { ...shown, demand, apparatus, scale, flow, calendars, size: stageSize(line.steps.length, orientation) };
  }
  const memo = {
    demand: remember<ReturnType<typeof demands>>(),
    apparatus: remember<ReturnType<typeof buildApparatus>>(),
    scale: remember<ReturnType<typeof beadScale>>(),
    flow: remember<ReturnType<typeof buildFlow>>(),
    calendars: remember<ReturnType<typeof calendar>[]>(),
  };
  let now: ReturnType<typeof workOut>;

  // Turning a neck's grip: one design unit of travel widens the neck by 1 / 2.4.
  let drag: { step: number; from: number; neck: number } | null = null;
  const travel = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return now.orientation === "across" ? ((event.clientY - box.top) / box.height) * now.size.height : ((event.clientX - box.left) / box.width) * now.size.width;
  };
  const turn = (event: PointerEvent, settled: boolean) => {
    if (!drag) return;
    const { step, from, neck } = drag;
    does.capacity(step, capacityOf(now.line, step, now.demand[step], neck + (travel(event) - from) / 2.4), settled);
  };
  const gripRows = rows((_: Vessel, step) => {
    const grip = el("button", { type: "button", class: "grip", role: "slider" }, el("i", { "aria-hidden": "true" }));
    grip.addEventListener("pointerdown", (event) => {
      grip.setPointerCapture(event.pointerId);
      drag = { step, from: travel(event), neck: now.apparatus.vessels[step].neck };
    });
    grip.addEventListener("pointermove", (event) => {
      if (drag?.step === step) turn(event, false);
    });
    grip.addEventListener("pointerup", (event) => {
      if (drag?.step !== step) return;
      if (Math.abs(travel(event) - drag.from) > 1) turn(event, true);
      drag = null;
    });
    grip.addEventListener("pointercancel", () => (drag = null));
    grip.addEventListener("keydown", (event) => {
      const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[event.key];
      if (!by) return;
      event.preventDefault();
      event.stopPropagation();
      const { capacity } = now.line.steps[step];
      const amount = capacity < 10 ? 0.1 : Math.max(1, Math.round(capacity * 0.02));
      does.capacity(step, Math.max(0.1, Math.round((capacity + by * amount) * 10) / 10), true);
    });
    return { node: grip };
  });
  const labelRows = rows((_: Vessel, step) => {
    const [name, amount, here] = [el("h3"), el("p"), el("p", { class: "here" })];
    const week = DAY_NAMES.map((weekday, index) => button({ "aria-label": weekday, title: weekday }, () => does.openDays(step, index), weekday[0]));
    const days = el("div", { class: "week", role: "group" }, ...week);
    return { node: el("li", {}, name, amount, here, days), name, amount, here, week, days };
  });

  const percent = (value: number, whole: number) => `${((value / whole) * 100).toFixed(3)}%`;
  const show = () => {
    const { line, orientation, demand, apparatus, scale, size, counts, day, poster } = now;
    const across = orientation === "across";
    const { vessels } = apparatus;
    const path = (u: number, from: number, to: number, attributes = {}) => {
      const [[x1, y1], [x2, y2]] = [place(apparatus, u, from), place(apparatus, u, to)];
      return svg("path", { ...attributes, d: `M${x1} ${y1}L${x2} ${y2}` });
    };
    const limitMark = (step: number) => {
      if (line.wipLimit === null || step === 0) return null;
      const { from, radius, gate, plug } = vessels[step];
      const filled = (line.wipLimit / scale.every) * scale.size ** 2 * 3.7;
      return path(Math.max(from + 8, gate - plug - 40 - filled / (2 * radius * 0.92)), -radius * 0.82, radius * 0.82);
    };

    set(node, { "data-orientation": orientation, "data-state": state, style: `aspect-ratio:${size.width} / ${size.height}` });
    set(cover, { "data-hidden": state === "live" });
    set(marks, { viewBox: `0 0 ${size.width} ${size.height}` });
    say(marks, ...line.steps.map((_, step) => limitMark(step)), ...vessels.map(({ gate, neck, plug }) => path(gate, plug - 1, GRIP(neck, plug), { class: "rod" })));
    const grips = gripRows(vessels, (row, { gate, neck, plug }, step) => {
      const { name, capacity } = line.steps[step];
      const [x, y] = place(apparatus, gate, GRIP(neck, plug));
      set(row.node, {
        style: `left:${percent(x, size.width)};top:${percent(y, size.height)}`,
        "aria-label": `${name} capacity`,
        "aria-orientation": across ? "vertical" : "horizontal",
        "aria-valuemin": capacityOf(line, step, demand[step], NECK_RANGE[0]),
        "aria-valuemax": capacityOf(line, step, demand[step], NECK_RANGE[1]),
        "aria-valuenow": capacity,
        "aria-valuetext": `${number(capacity)} ${perUnit(line)}`,
      });
    });
    const labelled = labelRows(vessels, (row, { from, gate, radius }, step) => {
      const { name, capacity, open, visits } = line.steps[step];
      set(row.node, {
        style: across
          ? `left:${percent(from - 6, size.width)};width:${percent(gate - from + 6, size.width)}`
          : `top:${percent((from + gate) / 2 - 8, size.height)};left:${percent(apparatus.axis + radius + 26, size.width)}`,
      });
      say(row.name, name);
      say(row.amount, el("b", {}, number(capacity)), ` ${perUnit(line)}`, visits < 0.985 && el("span", { class: "skips" }, `, ${Math.round((1 - visits) * 100)}% skip it`));
      say(row.here, el("b", {}, number(counts.here[step]?.[day] ?? 0)), " here, ", el("b", {}, number(counts.waiting[step]?.[day] ?? 0)), " in line", el("span", { class: "turnword" }, " for a turn"));
      set(row.days, { "aria-label": `${name} runs on ${openDaysText(open)}` });
      for (const [index, weekday] of row.week.entries()) set(weekday, { "aria-pressed": String(isOpen(open, index)) });
    });
    arrange(node, [canvas, poster && cover, state === "failed" && note, marks, ...grips, labels]);
    arrange(labels, labelled);
  };
  const become = (next: typeof state) => {
    state = next;
    show();
  };

  return {
    node,
    update(shown: Shown) {
      now = workOut(shown);
      show();
    },
    /** Starts drawing. Needs the canvas on the page, for its size. */
    start() {
      let renderer: GlassRenderer;
      try {
        renderer = new GlassRenderer(canvas);
      } catch {
        become("failed");
        return;
      }
      let shown = now;
      let grains = new Grains(shown.apparatus, shown.flow, { ...shown.scale, patience: shown.patience });
      grains.seek(clock.time);
      const gates: Gate[] = [];
      let last = 0;
      let frame = 0;
      let work = 0;
      let visible = true;
      let stale = 2;
      let shownDay = -1;

      const fit = () => {
        const box = canvas.getBoundingClientRect();
        const density = Math.min(2, window.devicePixelRatio || 1);
        if (renderer.resize(Math.round(box.width * density), Math.round(box.height * density))) stale = 2;
      };
      // The renderer only works out the light on the table when it has a size to draw at, so upright
      // glass is fitted first. Lying glass has always been drawn without that light.
      if (shown.apparatus.orientation === "down") fit();
      renderer.trace(shown.apparatus);
      const tick = (at: number) => {
        frame = requestAnimationFrame(tick);
        const dt = Math.min(0.05, (at - last) / 1000 || 0);
        last = at;
        if (!visible || document.hidden) return;
        const began = performance.now();
        const next = now;

        if (next.apparatus !== shown.apparatus || next.flow !== shown.flow || next.scale !== shown.scale) {
          const same = next.scale === shown.scale && next.apparatus.orientation === shown.apparatus.orientation && next.apparatus.vessels.length === shown.apparatus.vessels.length;
          if (same) grains.update(next.apparatus, next.flow, clock.time);
          else {
            grains = new Grains(next.apparatus, next.flow, { ...next.scale, patience: next.patience });
            grains.seek(clock.time);
            gates.length = 0;
          }
          renderer.trace(next.apparatus);
          shown = next;
          stale = 2;
        }

        if (clock.playing) {
          clock.time = Math.min(next.end, clock.time + (dt * clock.pace) / DAY_SECONDS);
          grains.advance(clock.time);
          if (clock.time >= next.end) does.end();
        }
        const today = Math.floor(Math.min(next.end - 1e-6, clock.time));
        if (today !== shownDay) does.day((shownDay = today));

        for (const [step, week] of next.calendars.entries()) {
          const target = week.nextOpen(clock.time) === clock.time ? 0 : Math.PI / 2;
          const gate = (gates[step] ??= { turn: target, lit: 0 });
          const turned = gate.turn + (target - gate.turn) * (next.still ? 1 : 1 - Math.exp(-dt * 11));
          if (Math.abs(turned - gate.turn) > 1e-4) stale = 2;
          gate.turn = Math.abs(target - turned) < 1e-3 ? target : turned;
        }

        if (!next.still && (clock.playing || grains.energy > 0.002)) {
          grains.step(dt || 1 / 60, clock.pace);
          stale = 2;
        }
        if (stale > 0) {
          renderer.draw(grains, gates);
          stale -= 1;
        }
        work = work * 0.95 + (performance.now() - began) * 0.05;
      };

      fit();
      new ResizeObserver(fit).observe(canvas);
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        stale = 2;
      }).observe(canvas);
      canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        become("failed");
        cancelAnimationFrame(frame);
      });
      canvas.addEventListener("seek", (event) => {
        grains.seek((event as CustomEvent<number>).detail);
        stale = 2;
      });
      window.queueglass = {
        beads: () => grains.count,
        held: () => grains.held(),
        time: () => clock.time,
        work: () => work,
        seek: (time) => {
          clock.time = time;
          grains.seek(time);
          stale = 2;
        },
      };
      frame = requestAnimationFrame((at) => {
        tick(at);
        become("live");
      });
    },
  };
}
