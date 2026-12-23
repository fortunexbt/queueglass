// The share link. Everything sits after the #, which browsers never send to a server. Links
// from before version 3 carry only names, capacities, the WIP limit and arrivals; they open
// with every step used by every item and open every day, which is what they meant then.
//
// A line inferred from dates also carries a dozen of the lines that fitted them (`b`), so that
// whoever opens the link sees the same doubts. The dates themselves are never in it.
import { EVERY_DAY } from "./calendar.ts";
import { parseDay } from "./arrivals.ts";
import { type Belief } from "./belief.ts";
import { type Traits } from "./infer.ts";
import { fromShape } from "./random.ts";
import { type Line, normalizeLine } from "./line.ts";

const DRAWS = 12;
const KNOTS = 8;
const pack = (value: number, scale: number) => Math.round(value * scale).toString(36);
const unpack = (text: string | undefined, scale: number) => (/^[0-9a-z]{1,8}$/.test(text ?? "") ? parseInt(text!, 36) / scale : NaN);

function encodeBelief({ steps }: Belief) {
  return steps
    .map((step) => {
      if (!step) return "";
      const { base, draws } = step;
      const every = Math.max(1, Math.floor(draws.length / DRAWS));
      const picked = [base, ...draws.filter((_, index) => index % every === 0).slice(0, DRAWS)];
      return picked
        .map((draw) => {
          const shape = draw.shape ? Array.from({ length: KNOTS }, (_, knot) => pack(fromShape(draw.shape!, (knot + 0.5) / KNOTS), 10)) : [];
          return [pack(draw.capacity, 10), pack(draw.hands, 1), pack(draw.variation, 100), pack(draw.away, 100), pack(draw.awaySpread, 100), ...shape].join(".");
        })
        .join("_");
    })
    .join("~");
}

/** The doubts a link carries, or null when it has none or they don't fit the line. */
export function decodeBelief(fragment: string, line: Line): Belief | null {
  const text = new URLSearchParams(fragment.replace(/^#/, "")).get("b");
  if (!text) return null;
  const steps = text.split("~").map((step) => {
    const draws = step.split("_").map((draw): Traits => {
      const [capacity, hands, variation, away, awaySpread, ...shape] = draw.split(".");
      const waits = shape.map((value) => unpack(value, 10));
      return { capacity: unpack(capacity, 10), hands: unpack(hands, 1), variation: unpack(variation, 100), away: unpack(away, 100), awaySpread: unpack(awaySpread, 100), ...(waits.length && { shape: waits }) };
    });
    const sound = draws.length > 1 && draws.length <= DRAWS + 1 && draws.every(({ shape = [], ...numbers }) => [...Object.values(numbers), ...shape].every(Number.isFinite) && numbers.capacity > 0 && numbers.hands >= 1 && numbers.hands <= 400 && shape.length <= KNOTS);
    return sound ? { base: draws[0], draws: draws.slice(1) } : null;
  });
  return steps.length === line.steps.length && steps.some(Boolean) ? { steps } : null;
}

export function encodeLine(line: Line, belief: Belief | null = null) {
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
  if (belief) params.set("b", encodeBelief(belief));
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
