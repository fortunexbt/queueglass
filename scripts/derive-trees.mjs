// Build the worked example from two NYC Parks tables: one row per report of a dangerous tree,
// with the day it was reported and the day an inspector first looked at it.
//
//   node scripts/derive-trees.mjs [folder to keep the raw answers in]
//
// Sources, on NYC Open Data, published by the Department of Parks and Recreation: mu46-p9is
// Forestry Service Requests and 4pt5-3vv4 Forestry Inspections. NYC Administrative Code
// 23-502(d) makes public data sets available without "license requirement or restrictions on
// their use", if the source, version and changes are stated. They are, in data/README.md and
// on the page.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { query } from "./nyc.mjs";

const BOROUGH = process.env.BOROUGH ?? "Staten Island";
const PAGE = 25_000;
const folder = process.argv[2];
if (folder) await mkdir(folder, { recursive: true });

/** Every row of a query, a page at a time, read back from the folder when it is already there. */
async function rows(name, dataset, select, where, size = PAGE) {
  const found = [];
  for (let page = 0; ; page += 1) {
    const file = folder && path.join(folder, `${name}-${page}.csv`);
    const text = file && existsSync(file) ? await readFile(file, "utf8") : await query(dataset, { select, where, order: "objectid", limit: size, offset: page * size });
    if (file && !existsSync(file)) await writeFile(file, text);
    const [header, ...lines] = text.trim().split("\n").map((line) => line.split(",").map((cell) => cell.replaceAll('"', "").trim()));
    for (const line of lines) found.push(Object.fromEntries(header.map((key, at) => [key, line[at] ?? ""])));
    if (lines.length < size) return found;
  }
}
const requests = await rows("hazards", "mu46-p9is", "globalid,boroughcode,srstatus,createddate", "createddate >= '2023-01-01' and createddate < '2024-01-01' and srcategory = 'Hazard'", 50_000);
const inspections = await rows("inspections", "4pt5-3vv4", "globalid,servicerequestglobalid,createddate,inspectiondate", "createddate >= '2023-01-01' and createddate < '2025-01-01' and servicerequestglobalid is not null");

const id = (text) => text.replace(/[{}]/g, "").toUpperCase();
const inspected = new Map();
for (const inspection of inspections) {
  const request = id(inspection.servicerequestglobalid);
  const date = (inspection.inspectiondate || inspection.createddate).slice(0, 10);
  if (!inspected.has(request) || date < inspected.get(request)) inspected.set(request, date);
}
const table = requests
  .filter((request) => request.boroughcode === BOROUGH)
  // Closed without a visit: it was never in line for an inspector.
  .filter((request) => inspected.has(id(request.globalid)) || request.srstatus === "Open")
  .map((request) => {
    const date = inspected.get(id(request.globalid)) ?? "";
    // The record stops with 2023, as an export made on New Year's Eve would.
    return [request.createddate.slice(0, 10), date < "2024-01-01" ? date : ""];
  })
  .sort((left, right) => (left.join() < right.join() ? -1 : 1));
const csv = `reported,inspection\n${table.map((row) => row.join(",")).join("\n")}\n`;
const target = process.env.OUT ?? path.join(import.meta.dirname, "..", "data", "nyc-tree-hazards-2023.csv");
await writeFile(target, csv);
console.log(BOROUGH, `${table.length} reports, ${table.filter((row) => row[1]).length} inspected`, "sha256", createHash("sha256").update(csv).digest("hex"));
