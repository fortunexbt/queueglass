import { type Line } from "../engine/line.ts";
import { type Forecast } from "../engine/study.ts";
import { dateOf, moment } from "../engine/words.ts";
import { arrange, el, rows, say, set } from "./dom.ts";

type Tube = { day: number; chance: number };

/** One tube a day, filled to the chance that everything is done by the end of it. */
export function forecastRack(onBatch: (batch: number) => void) {
  const input = el("input", { type: "number", inputmode: "numeric", min: 1, max: 20_000 });
  const arrives = document.createTextNode("");
  const by = el("b");
  const rack = el("div", { class: "rack", role: "img" });
  const node = el("div", { class: "forecast" },
    el("p", { class: "ask" }, "If ", el("label", {}, el("span", { class: "sr-only" }, "Items that arrive"), input), arrives),
    el("p", { class: "by" }, "80% chance by ", by),
    rack,
  );
  let batch = 1;
  const show = () => {
    if (input.value === "" || Number(input.value) !== batch) input.value = String(batch);
  };
  input.addEventListener("input", () => {
    batch = Math.min(20_000, Math.max(1, Math.round(input.valueAsNumber) || 1));
    show();
    onBatch(batch);
  });
  const tubes = rows((_: Tube) => {
    const [level, chance, small] = [el("i"), el("b"), el("small")];
    return { node: el("div", {}, el("span", { class: "tube" }, level), chance, small), level, chance, small };
  }, (tube) => tube.day);

  return {
    node,
    update(line: Line, day: number, wanted: number, result: Forecast, busy: boolean) {
      batch = wanted;
      const last = result.days.at(-1)!.day;
      const span = last - day + 1;
      const size = Math.max(1, Math.ceil(span / 14));
      const short = (at: number) => {
        const date = dateOf(line, at);
        if (!date) return ["day", String(at + 1)];
        const text = (options: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
        return [text({ weekday: "short" }), text({ day: "numeric", month: "short" })];
      };
      set(node, { "data-busy": busy });
      show();
      arrives.data = ` more ${batch === 1 ? "item arrives" : "items arrive"} on ${moment(line, day)}, when ${batch === 1 ? "is it" : "are they all"} done?`;
      say(by, moment(line, result.p80));
      set(rack, { "aria-label": `Half a chance by ${moment(line, result.p50)}, 80% by ${moment(line, result.p80)}, 95% by ${moment(line, result.p95)}` });
      const racked = tubes(
        Array.from({ length: Math.ceil(span / size) }, (_, index) => {
          const end = Math.min(last, day + (index + 1) * size - 1);
          return { day: end, chance: end < result.days[0].day ? 0 : result.days[end - result.days[0].day].chance };
        }),
        (row, tube) => {
          const [top, bottom] = short(tube.day);
          set(row.node, { "data-past": tube.chance >= 0.8 });
          set(row.level, { style: `height:${tube.chance * 100}%` });
          say(row.chance, `${Math.round(tube.chance * 100)}%`);
          say(row.small, top, el("br"), bottom);
        },
      );
      arrange(rack, racked);
    },
  };
}
