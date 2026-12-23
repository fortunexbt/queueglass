import { type Answers, RUNS, answer, curve } from "./answers.ts";
import { type Line } from "./line.ts";
import { Collector, forecast } from "./study.ts";
import { simulate } from "./simulate.ts";

export type Ask =
  | { kind: "line"; id: number; line: Line; curveStep: number | null }
  /** While something is being dragged: a few runs, straight away. */
  | { kind: "glance"; id: number; line: Line }
  | { kind: "curve"; id: number; line: Line; step: number }
  | { kind: "forecast"; id: number; line: Line; period: number; extra: number };
export type Reply = { id: number; kind: Ask["kind"]; part: Partial<Answers>; finished: boolean };

// The newest question of each kind wins. A new line also ends work on the old one.
const newest = { line: 0, curve: 0, forecast: 0 };
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run(ask: Ask, slot: keyof typeof newest, parts: Generator<Partial<Answers> | null>) {
  newest[slot] = ask.id;
  for (const part of parts) {
    if (part) postMessage({ id: ask.id, kind: ask.kind, part, finished: false } satisfies Reply);
    await breathe();
    if (newest[slot] !== ask.id) return;
  }
  postMessage({ id: ask.id, kind: ask.kind, part: {}, finished: true } satisfies Reply);
}

function* glance(line: Line) {
  const collector = new Collector(line);
  for (let seed = 1; seed <= RUNS.glance; seed += 1) collector.add(simulate(line, seed));
  yield { study: collector.result() };
}
function* chances({ line, period, extra }: Extract<Ask, { kind: "forecast" }>) {
  yield null;
  yield { forecast: { period, extra, result: forecast(line, period, extra, RUNS.forecast) } };
}

addEventListener("message", ({ data }: MessageEvent<Ask>) => {
  if (data.kind === "line") void run(data, "line", answer(data.line, data.curveStep));
  else if (data.kind === "glance") void run(data, "line", glance(data.line));
  else if (data.kind === "curve") void run(data, "curve", curve(data.line, data.step));
  else void run(data, "forecast", chances(data));
});
