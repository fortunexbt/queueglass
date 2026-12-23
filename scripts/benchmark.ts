// How good is the inference on real records? For every 311 stream: infer the step from the first
// 60% of requests, forecast the rest, and score each forecast against what happened. The rival
// resamples past times, corrected for requests still open at the cut.
//
//   node scripts/fetch-311.mjs <folder>
//   node scripts/benchmark.ts <folder> [first] [step]     first = 999 only sums up what has run
//
// Picks up where it left off, and writes data/benchmark-311.json from the streams run so far.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { finish } from "../src/engine/infer.ts";
import { type Dated, backtest, failed, stepRecord } from "../src/engine/record.ts";

type Stream = { agency: string; complaint: string; borough: string; count: number };

const [folder, first = "0", stride = "1"] = process.argv.slice(2);
if (!folder) throw new Error("node scripts/benchmark.ts <folder made by fetch-311.mjs>");
const streams: Stream[] = JSON.parse(readFileSync(path.join(folder, "streams.json"), "utf8"));
const scoresIn = path.join(folder, "scores");
mkdirSync(scoresIn, { recursive: true });
const DAY = 86_400_000;
const START = Date.UTC(2023, 0, 1) / DAY;
const YEAR = 365;
const day = (stamp: string) => {
  const date = stamp.replaceAll('"', "").slice(0, 10);
  return date ? Math.round(Date.parse(`${date}T00:00:00Z`) / DAY) - START : -1;
};

for (let index = Number(first); index < streams.length; index += Number(stride)) {
  const result = path.join(scoresIn, `${index}.json`);
  if (existsSync(result) || !existsSync(path.join(folder, `${index}.csv`))) continue;
  const rows = readFileSync(path.join(folder, `${index}.csv`), "utf8").trim().split("\n").slice(1).map((line) => {
    const [created, closed] = line.split(",").map(day);
    // The record stops when the year does, as an export made that day would.
    return Int32Array.from([created, closed >= YEAR || closed < created ? -1 : closed]);
  });
  const dated: Dated = { names: ["Created", "Closed"], rows, first: START, end: YEAR };
  const { record } = stepRecord(dated, 1);
  const score = finish(backtest(record, index + 1));
  writeFileSync(result, JSON.stringify(score));
  const { agency, complaint, borough } = streams[index];
  console.log(index, agency, complaint.slice(0, 24), borough, rows.length, score ? `${score.scored} scored, ${score.model.toFixed(2)} against ${score.resample.toFixed(2)}, 80% range held ${score.covered.toFixed(2)} against ${score.coveredResample.toFixed(2)}` : "too few");
}

const scores = streams.map((stream, index) => {
  const file = path.join(scoresIn, `${index}.json`);
  return { ...stream, score: existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined };
});
const ran = scores.filter(({ score }) => score !== undefined);
{
  const scored = ran.filter(({ score }) => score);
  const ratios = scored.map(({ score }) => score.model / score.resample).sort((left, right) => left - right);
  const items = scored.reduce((sum, { score }) => sum + score.scored, 0);
  const mean = (pick: (score: { scored: number } & Record<string, number>) => number) => scored.reduce((sum, { score }) => sum + pick(score) * score.scored, 0) / items;
  const summary = {
    source: "NYC Open Data, 311 Service Requests from 2020 to Present (erm2-nwe9), requests created in 2023",
    /** Streams that meet the rule, streams run so far, and streams with enough later items to score. */
    planned: streams.length,
    ran: ran.length,
    streams: scored.length,
    items,
    better: scored.filter(({ score }) => score.model < score.resample).length,
    close: scored.filter(({ score }) => score.model <= score.resample * 1.1).length,
    failed: scored.filter(({ score }) => failed(score)).length,
    medianRatio: ratios[ratios.length >> 1],
    model: mean((score) => score.model),
    resample: mean((score) => score.resample),
    covered: mean((score) => score.covered),
    coveredResample: mean((score) => score.coveredResample),
  };
  console.log(summary);
  const table = scored.map(({ agency, complaint, borough, score }) => ({ agency, complaint, borough, scored: score.scored, model: round(score.model), resample: round(score.resample), covered: round(score.covered), coveredResample: round(score.coveredResample) }));
  writeFileSync(path.join(import.meta.dirname, "..", "data", "benchmark-311.json"), `${JSON.stringify({ ...summary, table }, null, 1)}\n`);
}

function round(value: number) {
  return Math.round(value * 1000) / 1000;
}
