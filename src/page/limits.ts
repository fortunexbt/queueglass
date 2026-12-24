import { type LimitPoint, kneeOf } from "../engine/study.ts";
import { days, number } from "../engine/words.ts";
import { dye } from "../glass/optics.ts";
import { arrange, button, el, rows, say, set } from "./dom.ts";

/** What a WIP limit costs and buys: one tube per limit, filled to the output it keeps. */
export function limitTrade(onLimit: (limit: number | null) => void) {
  let current: number | null = null;
  const tubes = el("div", { class: "tubes", role: "group", "aria-label": "Most items at each step after the first" });
  const note = el("p", { class: "axis-note" }, "Each tube is a limit. Its level is the output that limit keeps, and its colour is how long items stay in the line once started.");
  const reading = el("p", { class: "reading" });
  const remove = button({ class: "plain" }, () => onLimit(null));
  const node = el("div", { class: "limits" });
  const list = rows(({ limit }: LimitPoint) => {
    const level = el("i");
    return { node: button({}, () => onLimit(limit === current ? null : limit), el("span", { class: "tube" }, level), el("b", {}, String(limit))), level };
  }, ({ limit }) => limit);

  return {
    node,
    update(limits: LimitPoint[], limit: number | null, patience: number) {
      current = limit;
      const knee = kneeOf(limits);
      const most = limits.at(-1)!;
      // The current limit may fall between two that were run.
      const near = limit === null ? null : limits.reduce((best, point) => (Math.abs(Math.log(point.limit / limit)) < Math.abs(Math.log(best.limit / limit)) ? point : best), limits[0]);
      const row = list(limits, (tube, point) => {
        set(tube.node, { "aria-pressed": String(near === point), "aria-label": `Limit ${point.limit}: ${Math.round(point.share * 100)}% of the output, ${days(point.days)} in the line` });
        set(tube.level, { style: `height:${point.share * 100}%;background:${dye(point.days / patience, 0.9)}` });
      });
      arrange(tubes, row);
      const above = most.limit > knee.limit && most.days > knee.days + 0.05 ? `. Above it, items sit longer (${days(most.days)} at ${most.limit}) for little extra output.` : ".";
      say(reading, `A limit of ${knee.limit} keeps ${Math.round(knee.share * 100)}% of the output, ${number(knee.perWeek)} a week, with items in the line for ${days(knee.days)}. Below that, steps run dry${above}`);
      say(remove, `Remove the limit of ${limit}`);
      arrange(node, [tubes, note, reading, limit !== null && remove]);
    },
  };
}
