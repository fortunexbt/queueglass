import { type Belief } from "../engine/belief.ts";
import { type Line } from "../engine/line.ts";
import { type Report } from "../engine/understand.ts";
import { checkText, traitTexts } from "../engine/words.ts";
import { el, svg } from "./dom.ts";

/**
 * What the dates gave away about each step. Every tick is one step that fits the record, so
 * a tight cluster is something the dates settle and a smear is something they don't.
 */
export function backwards(line: Line, belief: Belief, report: Report | null) {
  const steps = line.steps.map((step, index) => {
    const known = belief.steps[index];
    if (!known) return null;
    const traits = traitTexts(line, index, known.draws).map(({ name, text, ticks, from, to }) =>
      el("div", {},
        el("dt", {}, name),
        el("dd", {},
          text,
          svg("svg", { viewBox: "0 0 300 26", preserveAspectRatio: "none", "aria-hidden": "true" },
            svg("path", { class: "scale", d: "M0 25H300" }),
            svg("path", { class: "ticks", d: ticks.map((at) => `M${(2 + at * 296).toFixed(1)} 3V25`).join("") }),
          ),
          el("span", { "aria-hidden": "true" }, el("i", {}, from), el("i", {}, to)),
        ),
      ),
    );
    return el("article", {}, el("h3", {}, step.name), el("dl", {}, ...traits), report && el("p", { class: "check" }, checkText(report.backtests[index] ?? null)));
  });
  return el("div", { class: "backwards" }, ...steps);
}
