"use client";

import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react";

import { DAY_NAMES, calendar, isOpen } from "@/engine/calendar.ts";
import { type Belief, possible } from "@/engine/belief.ts";
import { type Line } from "@/engine/line.ts";
import { firstWeekday, simulate } from "@/engine/simulate.ts";
import { number, openDaysText, perUnit } from "@/engine/words.ts";
import { type Counts, buildFlow } from "@/glass/flow.ts";
import { type Orientation, NECK_RANGE, buildApparatus, place, stageSize } from "@/glass/geometry.ts";
import { Grains, beadScale } from "@/glass/grains.ts";
import { capacityOf, demands, neckOf } from "@/glass/necks.ts";
import { type Gate, GlassRenderer } from "@/glass/renderer.ts";

export type Clock = { time: number; playing: boolean; pace: number };
/** Seconds of watching per day of work, at normal pace. */
export const DAY_SECONDS = 2.6;
const GRIP = (neck: number, plug: number) => plug + 16 + neck * 1.4;

type Props = {
  line: Line;
  belief: Belief | null;
  /** The line as it was loaded, which fixes the scale of every neck. */
  original: Line;
  orientation: Orientation;
  clock: RefObject<Clock>;
  /** Days waited at which a bead is fully dark. */
  patience: number;
  /** Fullest each vessel gets in the original run. */
  peaks: number[];
  counts: Counts;
  day: number;
  end: number;
  still: boolean;
  poster: boolean;
  onDay: (day: number) => void;
  onEnd: () => void;
  onCapacity: (step: number, capacity: number, settled: boolean) => void;
  onOpenDays: (step: number, weekday: number) => void;
};

declare global {
  interface Window {
    /** For the browser test and the poster script: what is drawn, and the cost of drawing it. */
    queueglass?: { beads: () => number; held: () => number[]; time: () => number; work: () => number; seek: (time: number) => void };
  }
}

export default function Stage(props: Props) {
  const { line, belief, original, orientation, clock, patience, peaks, counts, day, end, still, poster, onCapacity, onOpenDays } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"waiting" | "live" | "failed">("waiting");
  const size = stageSize(line.steps.length, orientation);

  const demand = useMemo(() => demands(original), [original]);
  const apparatus = useMemo(
    () =>
      buildApparatus(
        orientation,
        line.steps.map((_, step) => neckOf(line, step, demand[step] ?? 1)),
        line.steps.map((step) => step.visits < 1),
      ),
    [orientation, line, demand],
  );
  const scale = useMemo(
    () => beadScale(buildApparatus(orientation, original.steps.map(() => 16), original.steps.map(() => false)), peaks),
    [orientation, original, peaks],
  );
  const flow = useMemo(() => buildFlow(line, simulate(possible(line, belief, 1), 1), scale.every), [line, belief, scale.every]);
  const calendars = useMemo(() => line.steps.map((step) => calendar(step.open, firstWeekday(line))), [line]);

  // The loop reads the newest of everything without restarting.
  const now = useRef({ apparatus, flow, calendars, scale, patience, end, still, onDay: props.onDay, onEnd: props.onEnd });
  useEffect(() => {
    now.current = { apparatus, flow, calendars, scale, patience, end, still, onDay: props.onDay, onEnd: props.onEnd };
  });

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let renderer: GlassRenderer;
    try {
      renderer = new GlassRenderer(element);
    } catch {
      const told = requestAnimationFrame(() => setState("failed"));
      return () => cancelAnimationFrame(told);
    }
    let shown = now.current;
    let grains = new Grains(shown.apparatus, shown.flow, { ...shown.scale, patience: shown.patience });
    grains.seek(clock.current.time);
    renderer.trace(shown.apparatus);
    const gates: Gate[] = [];
    let last = 0;
    let frame = 0;
    let work = 0;
    let visible = true;
    let stale = 2;
    let shownDay = -1;

    const fit = () => {
      const box = element.getBoundingClientRect();
      const density = Math.min(2, window.devicePixelRatio || 1);
      if (renderer.resize(Math.round(box.width * density), Math.round(box.height * density))) stale = 2;
    };
    const lost = (event: Event) => {
      event.preventDefault();
      setState("failed");
      cancelAnimationFrame(frame);
    };
    const tick = (at: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (at - last) / 1000 || 0);
      last = at;
      if (!visible || document.hidden) return;
      const began = performance.now();
      const next = now.current;
      const time = clock.current;

      if (next.apparatus !== shown.apparatus || next.flow !== shown.flow || next.scale !== shown.scale) {
        const same = next.scale === shown.scale && next.apparatus.orientation === shown.apparatus.orientation && next.apparatus.vessels.length === shown.apparatus.vessels.length;
        if (same) grains.update(next.apparatus, next.flow, time.time);
        else {
          grains = new Grains(next.apparatus, next.flow, { ...next.scale, patience: next.patience });
          grains.seek(time.time);
          gates.length = 0;
        }
        renderer.trace(next.apparatus);
        shown = next;
        stale = 2;
      }

      if (time.playing) {
        time.time = Math.min(next.end, time.time + (dt * time.pace) / DAY_SECONDS);
        grains.advance(time.time);
        if (time.time >= next.end) next.onEnd();
      }
      const today = Math.floor(Math.min(next.end - 1e-6, time.time));
      if (today !== shownDay) next.onDay((shownDay = today));

      for (const [step, week] of next.calendars.entries()) {
        const target = week.nextOpen(time.time) === time.time ? 0 : Math.PI / 2;
        const gate = (gates[step] ??= { turn: target, lit: 0 });
        const turned = gate.turn + (target - gate.turn) * (next.still ? 1 : 1 - Math.exp(-dt * 11));
        if (Math.abs(turned - gate.turn) > 1e-4) stale = 2;
        gate.turn = Math.abs(target - turned) < 1e-3 ? target : turned;
      }

      if (!next.still && (time.playing || grains.energy > 0.002)) {
        grains.step(dt || 1 / 60, time.pace);
        stale = 2;
      }
      if (stale > 0) {
        renderer.draw(grains, gates);
        stale -= 1;
      }
      work = work * 0.95 + (performance.now() - began) * 0.05;
    };

    fit();
    const sizes = new ResizeObserver(fit);
    sizes.observe(element);
    const sight = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      stale = 2;
    });
    sight.observe(element);
    element.addEventListener("webglcontextlost", lost);
    const seek = (event: Event) => {
      grains.seek((event as CustomEvent<number>).detail);
      stale = 2;
    };
    element.addEventListener("seek", seek);
    window.queueglass = {
      beads: () => grains.count,
      held: () => grains.held(),
      time: () => clock.current.time,
      work: () => work,
      seek: (time) => {
        clock.current.time = time;
        grains.seek(time);
        stale = 2;
      },
    };
    frame = requestAnimationFrame((at) => {
      tick(at);
      setState("live");
    });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      element.removeEventListener("webglcontextlost", lost);
      element.removeEventListener("seek", seek);
      delete window.queueglass;
    };
  }, [clock]);

  // Turning a neck's grip: one design unit of travel widens the neck by 1 / 2.4.
  const drag = useRef<{ step: number; from: number; neck: number } | null>(null);
  const across = orientation === "across";
  const travel = (event: ReactPointerEvent<Element>) => {
    const box = canvas.current!.getBoundingClientRect();
    return across ? ((event.clientY - box.top) / box.height) * size.height : ((event.clientX - box.left) / box.width) * size.width;
  };
  const neckAt = (event: ReactPointerEvent<Element>) => drag.current!.neck + (travel(event) - drag.current!.from) / 2.4;

  const limitMark = (step: number) => {
    if (line.wipLimit === null || step === 0) return null;
    const { from, radius, gate, plug } = apparatus.vessels[step];
    const filled = (line.wipLimit / scale.every) * scale.size ** 2 * 3.7;
    return Math.max(from + 8, gate - plug - 40 - filled / (2 * radius * 0.92));
  };
  const percent = (value: number, whole: number) => `${((value / whole) * 100).toFixed(3)}%`;

  return (
    <div className="stage" data-orientation={orientation} data-state={state} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
      <canvas ref={canvas} aria-hidden="true" />
      {poster && <div className="poster" data-hidden={state === "live" || undefined} aria-hidden="true" />}
      {state === "failed" && <p className="stage-note">This browser can&rsquo;t draw the glass, which needs WebGL2. Every number on the page still works.</p>}
      <svg className="marks" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">
        {line.steps.map((_, step) => {
          const u = limitMark(step);
          if (u === null) return null;
          const { radius } = apparatus.vessels[step];
          const [x1, y1] = place(apparatus, u, -radius * 0.82);
          const [x2, y2] = place(apparatus, u, radius * 0.82);
          return <path key={step} d={`M${x1} ${y1}L${x2} ${y2}`} />;
        })}
        {apparatus.vessels.map(({ gate, neck, plug }, step) => {
          const [x1, y1] = place(apparatus, gate, plug - 1);
          const [x2, y2] = place(apparatus, gate, GRIP(neck, plug));
          return <path key={step} className="rod" d={`M${x1} ${y1}L${x2} ${y2}`} />;
        })}
      </svg>
      {apparatus.vessels.map(({ gate, neck, plug }, step) => {
        const { name, capacity } = line.steps[step];
        const [x, y] = place(apparatus, gate, GRIP(neck, plug));
        const turn = (next: number, settled: boolean) => onCapacity(step, capacityOf(line, step, demand[step], next), settled);
        const nudge = (by: number) => {
          const amount = capacity < 10 ? 0.1 : Math.max(1, Math.round(capacity * 0.02));
          onCapacity(step, Math.max(0.1, Math.round((capacity + by * amount) * 10) / 10), true);
        };
        return (
          <button
            key={step}
            type="button"
            className="grip"
            style={{ left: percent(x, size.width), top: percent(y, size.height) }}
            role="slider"
            aria-label={`${name} capacity`}
            aria-orientation={across ? "vertical" : "horizontal"}
            aria-valuemin={capacityOf(line, step, demand[step], NECK_RANGE[0])}
            aria-valuemax={capacityOf(line, step, demand[step], NECK_RANGE[1])}
            aria-valuenow={capacity}
            aria-valuetext={`${number(capacity)} ${perUnit(line)}`}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { step, from: travel(event), neck };
            }}
            onPointerMove={(event) => {
              if (drag.current?.step === step) turn(neckAt(event), false);
            }}
            onPointerUp={(event) => {
              if (drag.current?.step !== step) return;
              if (Math.abs(travel(event) - drag.current.from) > 1) turn(neckAt(event), true);
              drag.current = null;
            }}
            onPointerCancel={() => (drag.current = null)}
            onKeyDown={(event) => {
              const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[event.key];
              if (!by) return;
              event.preventDefault();
              event.stopPropagation();
              nudge(by);
            }}
          >
            <i aria-hidden="true" />
          </button>
        );
      })}
      <ol className="labels">
        {apparatus.vessels.map(({ from, gate, radius }, step) => {
          const { name, capacity, open, visits } = line.steps[step];
          const spot = across
            ? { left: percent(from - 6, size.width), width: percent(gate - from + 6, size.width) }
            : { top: percent((from + gate) / 2 - 8, size.height), left: percent(apparatus.axis + radius + 26, size.width) };
          return (
            <li key={step} style={spot}>
              <h3>{name}</h3>
              <p>
                <b>{number(capacity)}</b> {perUnit(line)}
                {visits < 0.985 && <span className="skips">, {Math.round((1 - visits) * 100)}% skip it</span>}
              </p>
              <p className="here">
                <b>{number(counts.here[step]?.[day] ?? 0)}</b> here, <b>{number(counts.waiting[step]?.[day] ?? 0)}</b> in line<span className="turnword"> for a turn</span>
              </p>
              <div className="week" role="group" aria-label={`${name} runs on ${openDaysText(open)}`}>
                {DAY_NAMES.map((weekday, index) => (
                  <button key={weekday} type="button" aria-pressed={isOpen(open, index)} aria-label={weekday} title={weekday} onClick={() => onOpenDays(step, index)}>
                    {weekday[0]}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
