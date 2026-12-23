"use client";

import { type PointerEvent as ReactPointerEvent, useRef } from "react";

import { type Curve } from "@/engine/answers.ts";
import { type Line } from "@/engine/line.ts";
import { type Study } from "@/engine/study.ts";
import { days, number, perUnit } from "@/engine/words.ts";
import { dye } from "@/glass/optics.ts";

const W = 640;
const H = 360;
const BOX = { left: 58, right: 18, top: 16, bottom: 46 };

function between(points: Curve["points"], load: number, key: "p85" | "p50") {
  const at = points.findIndex((point) => point.load >= load);
  if (at <= 0) return points[at < 0 ? points.length - 1 : 0][key];
  const [left, right] = [points[at - 1], points[at]];
  return left[key] + ((right[key] - left[key]) * (load - left.load)) / (right.load - left.load);
}

/** Time through the line against how busy one step is. The bead is where the step is now. */
export default function LoadCurve({ line, study, curve, patience, onStep, onCapacity }: { line: Line; study: Study; curve: Curve; patience: number; onStep: (step: number) => void; onCapacity: (step: number, capacity: number, settled: boolean) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const { points } = curve;
  const step = Math.min(curve.step, line.steps.length - 1);
  const [low, high] = [points[0].load, points.at(-1)!.load];
  const top = Math.max(points[0].p85 * 2.6, Math.min(points.at(-1)!.p85, points[0].p85 * 5));
  const x = (load: number) => BOX.left + ((Math.min(high, Math.max(low, load)) - low) / (high - low)) * (W - BOX.left - BOX.right);
  const y = (time: number) => H - BOX.bottom - (Math.min(top * 1.06, time) / top) * (H - BOX.top - BOX.bottom);
  const load = study.steps[step]?.load ?? low;
  const here = between(points, load, "p85");
  const { capacity, name } = line.steps[step];
  /** The curve up to where it leaves the top of the chart. */
  const seen = (key: "p85" | "p50") => {
    const over = points.findIndex((point) => point[key] > top);
    if (over <= 0) return points.map((point) => ({ load: point.load, time: point[key] }));
    const [left, right] = [points[over - 1], points[over]];
    const share = (top - left[key]) / (right[key] - left[key]);
    return [...points.slice(0, over).map((point) => ({ load: point.load, time: point[key] })), { load: left.load + share * (right.load - left.load), time: top }];
  };
  const path = (key: "p85" | "p50") => seen(key).map(({ load: at, time }, index) => `${index ? "L" : "M"}${x(at).toFixed(1)} ${y(time).toFixed(1)}`).join("");
  const tube = seen("p85");
  // The load falls as capacity rises, so the product stays put while dragging.
  const demand = capacity * load;
  const move = (event: ReactPointerEvent, settled: boolean) => {
    const box = svg.current!.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    const wanted = low + ((at - BOX.left) / (W - BOX.left - BOX.right)) * (high - low);
    const next = demand / Math.min(high, Math.max(low, wanted));
    onCapacity(step, next < 10 ? Math.round(next * 10) / 10 : Math.round(next), settled);
  };
  const ticks = [0, 1, 2, 3, 4].map((tick) => (top / 4) * tick);

  return (
    <div className="curve">
      <div className="picker" role="group" aria-label="Step">
        {line.steps.length > 1 && line.steps.map((other, index) => (
          <button key={index} type="button" aria-pressed={index === step} onClick={() => onStep(index)}>
            {other.name}
          </button>
        ))}
      </div>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`At ${Math.round(load * 100)}% busy, 85 in 100 items are through in ${days(here)}. At 97% busy it would be ${days(between(points, 0.97, "p85"))}.`}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragging.current = true;
          move(event, false);
        }}
        onPointerMove={(event) => dragging.current && move(event, false)}
        onPointerUp={(event) => {
          if (dragging.current) move(event, true);
          dragging.current = false;
        }}
        onPointerCancel={() => (dragging.current = false)}
      >
        {ticks.map((time) => (
          <g key={time}>
            <path className="tick" d={`M${BOX.left} ${y(time)}H${W - BOX.right}`} />
            <text x={BOX.left - 10} y={y(time) + 5} textAnchor="end">
              {number(time)}
            </text>
          </g>
        ))}
        {[0.2, 0.4, 0.6, 0.8, 1].map((mark) => (
          <text key={mark} x={x(mark)} y={H - 20} textAnchor="middle">
            {Math.round(mark * 100)}%
          </text>
        ))}
        <path className="median" d={path("p50")} />
        <path className="glass-out" d={path("p85")} />
        <path className="glass-in" d={path("p85")} />
        {tube.slice(1).map((point, index) => (
          <path key={point.load} className="fill" stroke={dye((point.time + tube[index].time) / 2 / patience)} d={`M${x(tube[index].load)} ${y(tube[index].time)}L${x(point.load)} ${y(point.time)}`} />
        ))}
        <path className="glass-shine" d={path("p85")} />
        <path className="drop" d={`M${x(load)} ${y(here)}V${H - BOX.bottom}`} />
        <circle className="handle" cx={x(load)} cy={y(here)} r={13} />
      </svg>
      <p className="axis-note">
        Across: how busy {name} is while it&rsquo;s open. Up: days until 85 in 100 items are through. The thin line is the median.
      </p>
      <p className="reading">
        At {number(capacity)} {perUnit(line)}, {name} is {Math.round(load * 100)}% busy and slow items take {days(study.spread.p85)}.{" "}
        {load < 0.94 ? `Let it fill to 97% and they would take ${days(between(points, 0.97, "p85"))}.` : "It is on the steep part, where a little more work costs a lot of time."}
      </p>
    </div>
  );
}
