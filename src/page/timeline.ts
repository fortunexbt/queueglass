import { type Line } from "../engine/line.ts";
import { periodDays } from "../engine/simulate.ts";
import { dateOf, moment } from "../engine/words.ts";
import { el, remember, say, set, svg } from "./dom.ts";

const W = 1000;
const H = 74;

function draw(line: Line, total: Uint32Array) {
  const span = total.length;
  const size = periodDays(line);
  const x = (at: number) => ((at / span) * W).toFixed(2);
  const most = Math.max(1, ...total);
  const heaviest = Math.max(1, ...line.arrivals);
  const y = (count: number) => (H - 18 - (count / most) * (H - 26)).toFixed(2);
  const area = `M0 ${H - 18}${[...total].map((count, at) => `L${x(at + 0.5)} ${y(count)}`).join("")}L${W} ${H - 18}Z`;
  const bars = line.arrivals.map((count, period) => (count ? `M${x((period + 0.5) * size)} ${H - 17}v${((count / heaviest) * 16).toFixed(2)}` : "")).join("");
  // Months where the dates are known, otherwise a mark every so many days.
  const marks: { at: number; text: string }[] = [];
  const gap = Math.max(1, Math.ceil(span / 12));
  let previous = "";
  for (let at = 0; at < span; at += 1) {
    const date = dateOf(line, at);
    if (date) {
      const month = date.slice(0, 7);
      if (month !== previous && (date.endsWith("-01") || at === 0)) marks.push({ at, text: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) });
      previous = month;
    } else if (at % gap === 0) marks.push({ at, text: String(at + 1) });
  }
  const every = Math.ceil(marks.length / 13);
  return { area, bars, marks: marks.filter((_, index) => index % every === 0) };
}

/** The whole replay as one graduated tube: what arrived, and how much was in the line. */
export function timeline(onSeek: (day: number) => void) {
  const amount = svg("path", { class: "amount" });
  const arrivals = svg("path", { class: "arrivals" });
  const playhead = el("div", { class: "playhead", "aria-hidden": "true" });
  const input = el("input", { type: "range", min: 0, "aria-label": "Day of the replay" });
  const months = el("div", { class: "months", "aria-hidden": "true" });
  input.addEventListener("input", () => onSeek(Number(input.value)));
  const drawn = remember<ReturnType<typeof draw>>();

  return {
    node: el("div", { class: "timeline" }, svg("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" }, amount, arrivals), playhead, input, months),
    update(line: Line, total: Uint32Array, day: number) {
      const span = total.length;
      const at = Math.min(day, span - 1);
      const { area, bars, marks } = drawn([line, total], () => draw(line, total));
      set(amount, { d: area });
      set(arrivals, { d: bars, style: `stroke-width:${Math.max(0.8, (W / span) * periodDays(line) * 0.62)}` });
      set(playhead, { style: `left:${((at + 0.5) / span) * 100}%` });
      set(input, { max: span - 1, "aria-valuetext": moment(line, day) });
      if (input.value !== String(at)) input.value = String(at);
      say(months, ...marks.map((mark) => el("span", { style: `left:${(mark.at / span) * 100}%` }, mark.text)));
    },
  };
}
