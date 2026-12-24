import { type Line } from "../engine/line.ts";
import { type Change, type Lever, type Study, rankLevers, worthOf } from "../engine/study.ts";
import { changeText, days, odds } from "../engine/words.ts";
import { dye } from "../glass/optics.ts";
import { arrange, button, el, rows, say, set, svg } from "./dom.ts";

/** A hundred beads, one for each item in a hundred, from the quickest to the slowest. */
export function vial() {
  const deep = 4;
  const bead = (index: number, attributes: { left: number; top: number; r: number; fill?: string; opacity?: number }) => {
    const { left, top, ...rest } = attributes;
    return svg("circle", { cx: left + Math.floor(index / deep) * 15.6, cy: top + (index % deep) * 15, ...rest });
  };
  const beads = Array.from({ length: 100 }, (_, index) => bead(index, { left: 20, top: 14.5, r: 6.9 }));
  const node = svg("svg", { class: "vial", viewBox: "0 0 416 74", role: "img" },
    svg("path", { class: "vial-glass", d: "M20 5H396a16 16 0 0 1 16 16V53a16 16 0 0 1-16 16H20Q4 69 4 53V21Q4 5 20 5Z" }),
    ...beads,
    ...beads.map((_, index) => bead(index, { left: 18, top: 12.4, r: 1.7, fill: "#fff", opacity: 0.75 })),
    svg("path", { class: "vial-mark", d: "M347.3 0V74" }),
  );
  return {
    node,
    update(dots: number[], patience: number, label: string) {
      set(node, { "aria-label": label });
      for (const [index, time] of dots.entries()) set(beads[index], { fill: dye(time / patience) });
    },
  };
}

/** One bead for each line that fits the dates: solid where the change helped, hollow where it didn't. */
const oddsBeads = ({ helped, runs }: Lever) =>
  Array.from({ length: runs }, (_, index) => svg("circle", { cx: 8 + Math.floor(index / 2) * 16.2, cy: 11 + (index % 2) * 17, r: 6.6, "data-helped": index < helped }));

export function leverList(onTry: (change: Change) => void) {
  const node = el("ol", { class: "levers" });
  const list = rows(({ change }: Lever) => {
    const [title, effect, said] = [el("h3"), el("p"), el("p")];
    const beads = svg("svg", { class: "odds", viewBox: "0 0 326 40", role: "img" });
    const row = el("li", {}, el("div", {}, title, effect), el("div", { class: "chance" }, beads, said), button({ class: "turn" }, () => onTry(change), "Try it"));
    return { node: row, title, effect, beads, said };
  }, ({ change }) => JSON.stringify(change));

  return {
    node,
    update(line: Line, study: Study, levers: Lever[], lead: Change | undefined) {
      const worth = worthOf(study.spread.p85);
      const ranked = list(rankLevers(levers), (row, lever) => {
        const { change, helped, runs, low, saved, high } = lever;
        set(row.node, { "data-best": JSON.stringify(change) === JSON.stringify(lead) });
        say(row.title, changeText(line, change));
        if (high < worth) say(row.effect, "Makes no real difference in any of them");
        else say(row.effect, "Slow items finish ", el("b", {}, days(Math.max(0, saved))), ` sooner${high - low >= worth ? `, somewhere between ${days(Math.max(0, low))} and ${days(high)}` : ""}`);
        set(row.beads, { "aria-label": `Helped in ${helped} of ${runs}` });
        say(row.beads, ...oddsBeads(lever));
        say(row.said, odds(lever));
      });
      arrange(node, ranked);
    },
  };
}
