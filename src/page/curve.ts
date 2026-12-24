import { type Curve } from "../engine/answers.ts";
import { type Line } from "../engine/line.ts";
import { type Study } from "../engine/study.ts";
import { days, number, perUnit } from "../engine/words.ts";
import { dye } from "../glass/optics.ts";
import { arrange, button, el, rows, say, set, svg } from "./dom.ts";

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
export function loadCurve(onStep: (step: number) => void, onCapacity: (step: number, capacity: number, settled: boolean) => void) {
  const picker = el("div", { class: "picker", role: "group", "aria-label": "Step" });
  const steps = rows((_: { name: string }, index) => ({ node: button({}, () => onStep(index)) }));
  const tickRows = rows((_: number) => {
    const [mark, text] = [svg("path", { class: "tick" }), svg("text", { x: BOX.left - 10, "text-anchor": "end" })];
    return { node: svg("g", {}, mark, text), mark, text };
  });
  const loads = [0.2, 0.4, 0.6, 0.8, 1].map((mark) => ({ mark, node: svg("text", { y: H - 20, "text-anchor": "middle" }, `${Math.round(mark * 100)}%`) }));
  const fillRows = rows((_: { d: string; stroke: string }) => ({ node: svg("path", { class: "fill" }) }));
  const [outside, inside, shine] = ["glass-out", "glass-in", "glass-shine"].map((name) => svg("path", { class: name }));
  const median = svg("path", { class: "median" });
  const drop = svg("path", { class: "drop" });
  const handle = svg("circle", { class: "handle", r: 13 });
  const chart = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
  const [note, reading] = [el("p", { class: "axis-note" }), el("p", { class: "reading" })];

  let now = { step: 0, low: 0, high: 1, demand: 0 };
  // The load falls as capacity rises, so the product stays put while dragging. It is taken once,
  // because the load on screen trails the capacity by a rerun.
  let demand: number | null = null;
  const move = (event: PointerEvent, settled: boolean) => {
    if (demand === null) return;
    const { step, low, high } = now;
    const box = chart.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    const wanted = low + ((at - BOX.left) / (W - BOX.left - BOX.right)) * (high - low);
    const next = demand / Math.min(high, Math.max(low, wanted));
    onCapacity(step, next < 10 ? Math.round(next * 10) / 10 : Math.round(next), settled);
  };
  chart.addEventListener("pointerdown", (event) => {
    chart.setPointerCapture(event.pointerId);
    demand = now.demand;
    move(event, false);
  });
  chart.addEventListener("pointermove", (event) => move(event, false));
  chart.addEventListener("pointerup", (event) => {
    move(event, true);
    demand = null;
  });
  chart.addEventListener("pointercancel", () => (demand = null));

  return {
    node: el("div", { class: "curve" }, picker, chart, note, reading),
    update(line: Line, study: Study, curve: Curve, patience: number) {
      const { points } = curve;
      const step = Math.min(curve.step, line.steps.length - 1);
      const [low, high] = [points[0].load, points.at(-1)!.load];
      const top = Math.max(points[0].p85 * 2.6, Math.min(points.at(-1)!.p85, points[0].p85 * 5));
      const x = (load: number) => BOX.left + ((Math.min(high, Math.max(low, load)) - low) / (high - low)) * (W - BOX.left - BOX.right);
      const y = (time: number) => H - BOX.bottom - (Math.min(top * 1.06, time) / top) * (H - BOX.top - BOX.bottom);
      const load = study.steps[step]?.load ?? low;
      const here = between(points, load, "p85");
      const { capacity, name } = line.steps[step];
      now = { step, low, high, demand: capacity * load };
      /** The curve up to where it leaves the top of the chart. */
      const seen = (key: "p85" | "p50") => {
        const over = points.findIndex((point) => point[key] > top);
        if (over <= 0) return points.map((point) => ({ load: point.load, time: point[key] }));
        const [left, right] = [points[over - 1], points[over]];
        const share = (top - left[key]) / (right[key] - left[key]);
        return [...points.slice(0, over).map((point) => ({ load: point.load, time: point[key] })), { load: left.load + share * (right.load - left.load), time: top }];
      };
      const path = (spots: { load: number; time: number }[]) => spots.map(({ load: at, time }, index) => `${index ? "L" : "M"}${x(at).toFixed(1)} ${y(time).toFixed(1)}`).join("");
      const tube = seen("p85");

      const picks = steps(line.steps.length > 1 ? line.steps : [], (row, other, index) => {
        set(row.node, { "aria-pressed": String(index === step) });
        say(row.node, other.name);
      });
      arrange(picker, picks);
      const late = days(between(points, 0.97, "p85"));
      set(chart, { "aria-label": `At ${Math.round(load * 100)}% busy, 85 in 100 items are through in ${days(here)}. At 97% busy it would be ${late}.` });
      const ticks = tickRows([0, 1, 2, 3, 4].map((tick) => (top / 4) * tick), (row, time) => {
        set(row.mark, { d: `M${BOX.left} ${y(time)}H${W - BOX.right}` });
        set(row.text, { y: y(time) + 5 });
        say(row.text, number(time));
      });
      for (const { mark, node } of loads) set(node, { x: x(mark) });
      set(median, { d: path(seen("p50")) });
      for (const node of [outside, inside, shine]) set(node, { d: path(tube) });
      const fills = fillRows(
        tube.slice(1).map((point, index) => ({ d: `M${x(tube[index].load)} ${y(tube[index].time)}L${x(point.load)} ${y(point.time)}`, stroke: dye((point.time + tube[index].time) / 2 / patience) })),
        (row, fill) => set(row.node, fill),
      );
      set(drop, { d: `M${x(load)} ${y(here)}V${H - BOX.bottom}` });
      set(handle, { cx: x(load), cy: y(here) });
      arrange(chart, [...ticks, ...loads.map(({ node }) => node), median, outside, inside, ...fills, shine, drop, handle]);
      say(note, `Across: how busy ${name} is while it’s open. Up: days until 85 in 100 items are through. The thin line is the median.`);
      say(reading, `At ${number(capacity)} ${perUnit(line)}, ${name} is ${Math.round(load * 100)}% busy and slow items take ${days(study.spread.p85)}. ${load < 0.94 ? `Let it fill to 97% and they would take ${late}.` : "It is on the steep part, where a little more work costs a lot of time."}`);
    },
  };
}
