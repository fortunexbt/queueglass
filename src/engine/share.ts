// The share link. Everything sits after the #, which browsers never send to a server. Links
// from before version 3 carry only names, capacities, the WIP limit and arrivals; they open
// with every step used by every item and open every day, which is what they meant then.
import { EVERY_DAY } from "./calendar.ts";
import { parseDay } from "./arrivals.ts";
import { type Line, normalizeLine } from "./line.ts";

export function encodeLine(line: Line) {
  const params = new URLSearchParams();
  for (const step of line.steps) params.append("s", `${step.name}:${step.capacity}`);
  const { steps } = line;
  if (steps.some((step) => step.hands !== 1)) params.set("h", steps.map((step) => step.hands).join("."));
  if (steps.some((step) => step.visits !== 1)) params.set("v", steps.map((step) => Math.round(step.visits * 100)).join("."));
  if (steps.some((step) => step.open !== EVERY_DAY)) params.set("d", steps.map((step) => step.open).join("."));
  if (steps.some((step) => step.away > 0)) params.set("w", steps.map((step) => `${step.away}_${step.awaySpread}`).join("-"));
  if (steps.some((step) => step.variation !== 1)) params.set("cv", steps.map((step) => step.variation).join("_"));
  if (line.wipLimit !== null) params.set("wip", String(line.wipLimit));
  params.set("unit", line.unit);
  if (line.start) params.set("start", line.start);
  params.set("a", line.arrivals.join(","));
  return params.toString();
}

export function decodeLine(fragment: string): Line | null {
  const params = new URLSearchParams(fragment.replace(/^#/, ""));
  const list = (key: string) => params.get(key)?.split(".").map(Number) ?? [];
  const [hands, visits, open] = [list("h"), list("v"), list("d")];
  const away = params.get("w")?.split("-").map((pair) => pair.split("_").map(Number)) ?? [];
  const variation = params.get("cv")?.split("_") ?? [];
  const start = params.get("start");
  return normalizeLine({
    steps: params.getAll("s").map((value, index) => {
      const at = value.lastIndexOf(":");
      return {
        name: value.slice(0, at),
        capacity: value.slice(at + 1),
        hands: hands[index] || undefined,
        visits: visits[index] ? visits[index] / 100 : undefined,
        open: open[index] || undefined,
        variation: variation[index],
        away: away[index]?.[0],
        awaySpread: away[index]?.[1],
      };
    }),
    wipLimit: params.get("wip"),
    arrivals: (params.get("a") ?? "").split(",").filter(Boolean),
    unit: params.get("unit"),
    start: start && parseDay(start) !== null ? start : null,
  });
}
