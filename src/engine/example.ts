// The worked example goes in the way a visitor's file would: a table with a date column per
// event and nothing else. Made by scripts/derive-trees.mjs, described in data/README.md.
import { type Answers, allAnswers, busiestDay } from "./answers.ts";
import { parseArrivals } from "./arrivals.ts";
import { possible } from "./belief.ts";
import { finish } from "./infer.ts";
import { simulate } from "./simulate.ts";
import { type Understood, understand } from "./understand.ts";
import { buildFlow, dailyCounts } from "../glass/flow.ts";

export const EXAMPLE_FILE = "nyc-tree-hazards-2023.csv";
export const exampleSource = {
  about: "Dangerous trees reported in Manhattan in 2023, each waiting for an inspector and then a crew.",
  what: "Every request about a hazardous tree in Manhattan that reached NYC Parks in 2023, with the day it was reported, the day an inspector first looked, and the day the last crew finished. The record stops on 31 December, so trees still waiting then count as still waiting.",
  downloaded: "23 December 2026",
};

let ready: Promise<{ about: string; understood: Understood; built: Answers }> | null = null;

/** Infer the example and answer everything the page asks about it. Slow, so it runs once a build. */
export function example(read: (file: string) => Promise<string>) {
  return (ready ??= read(EXAMPLE_FILE).then((csv) => {
    const parsed = parseArrivals(csv, "day");
    if ("error" in parsed || !parsed.dated) throw new Error("The example has no dates in it.");
    const understood = finish(understand(parsed.dated));
    if ("error" in understood) throw new Error(understood.error);
    const { line, belief } = understood;
    const flow = buildFlow(line, simulate(possible(line, belief, 1), 1));
    const period = Math.min(line.arrivals.length - 1, busiestDay(dailyCounts(flow, Math.max(1, Math.ceil(flow.end))).total));
    return { about: exampleSource.about, understood, built: allAnswers(line, belief, period) };
  }));
}
