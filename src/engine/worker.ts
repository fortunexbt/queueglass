import { type Answers, RUNS, answer, curve } from "./answers.ts";
import { type Belief, possible } from "./belief.ts";
import { type Line } from "./line.ts";
import { type Dated } from "./record.ts";
import { simulate } from "./simulate.ts";
import { Collector, forecast } from "./study.ts";
import { type Progress, type Understood, understand } from "./understand.ts";

type About = { line: Line; belief: Belief | null };
export type Ask =
  | ({ kind: "line"; id: number; curveStep: number | null } & About)
  /** While something is being dragged: a few runs, straight away. */
  | ({ kind: "glance"; id: number } & About)
  | ({ kind: "curve"; id: number; step: number } & About)
  | ({ kind: "forecast"; id: number; period: number; batch: number } & About)
  /** Work backwards from dates to a line. */
  | { kind: "dates"; id: number; dated: Dated };
export type Part = Partial<Answers> & { progress?: Progress; understood?: Understood | { error: string } };
export type Reply = { id: number; kind: Ask["kind"]; part: Part; finished: boolean };

// The newest question of each kind wins. A new line also ends work on the old one.
const newest = { line: 0, curve: 0, forecast: 0 };
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run(ask: Ask, slot: keyof typeof newest, parts: Generator<Part | null>) {
  newest[slot] = ask.id;
  for (const part of parts) {
    if (part) postMessage({ id: ask.id, kind: ask.kind, part, finished: false } satisfies Reply);
    await breathe();
    if (newest[slot] !== ask.id) return;
  }
  postMessage({ id: ask.id, kind: ask.kind, part: {}, finished: true } satisfies Reply);
}

function* glance({ line, belief }: About): Generator<Part> {
  const collector = new Collector(line);
  for (let seed = 1; seed <= RUNS.glance; seed += 1) collector.add(simulate(possible(line, belief, seed), seed));
  yield { study: collector.result() };
}
function* chances({ line, belief, period, batch }: Extract<Ask, { kind: "forecast" }>): Generator<Part | null> {
  yield null;
  yield { forecast: { period, batch, result: forecast(line, period, batch, RUNS.forecast, belief) } };
}
function* dates(dated: Dated): Generator<Part> {
  const work = understand(dated);
  for (;;) {
    const { done, value } = work.next();
    if (done) return yield { understood: value };
    yield { progress: value };
  }
}

addEventListener("message", ({ data }: MessageEvent<Ask>) => {
  if (data.kind === "line") void run(data, "line", answer(data.line, data.belief, data.curveStep));
  else if (data.kind === "glance") void run(data, "line", glance(data));
  else if (data.kind === "curve") void run(data, "curve", curve(data.line, data.belief, data.step));
  else if (data.kind === "dates") void run(data, "line", dates(data.dated));
  else void run(data, "forecast", chances(data));
});
