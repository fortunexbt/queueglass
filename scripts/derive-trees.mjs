// Build the worked example from three NYC Parks tables: one row per request about a dangerous
// tree, with the day it was reported, first inspected, and the day its work was finished.
//
//   node scripts/derive-trees.mjs [folder to keep the raw answers in]
//
// Sources, all on NYC Open Data, published by the Department of Parks and Recreation:
//   mu46-p9is Forestry Service Requests, 4pt5-3vv4 Forestry Inspections, bdjm-n7q4 Forestry
//   Work Orders. NYC Administrative Code 23-502(d) makes public data sets available "without
//   any license requirement or restrictions on their use", if the source, version and changes
//   are stated. They are, in data/README.md and on the page.
//
// The changes: requests in one borough and category created in 2023, leaving out the ones
// closed without a visit; joined by the ids the
// tables share; times cut to days; the ids, places and people dropped.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { query } from "./nyc.mjs";

export const BOROUGH = "Manhattan";
export const CATEGORY = "Hazard";
const PAGE = 25_000;
const folder = process.argv[2];
if (folder) await mkdir(folder, { recursive: true });

/** Every row of a query, a page at a time, read back from the folder when it is already there. */
async function rows(name, dataset, select, where) {
  const found = [];
  for (let page = 0; ; page += 1) {
    const file = folder && path.join(folder, `${name}-${page}.csv`);
    const text = file && existsSync(file) ? await readFile(file, "utf8") : await query(dataset, { select, where, order: "objectid", limit: PAGE, offset: page * PAGE });
    if (file && !existsSync(file)) await writeFile(file, text);
    const [header, ...lines] = text.trim().split("\n").map((line) => line.split(",").map((cell) => cell.replaceAll('"', "").trim()));
    for (const line of lines) found.push(Object.fromEntries(header.map((key, at) => [key, line[at] ?? ""])));
    if (lines.length < PAGE) return found;
  }
}
const YEARS = "createddate >= '2023-01-01' and createddate < '2025-01-01'";
const requests = await rows("requests", "mu46-p9is", "globalid,boroughcode,srcategory,createddate,closeddate", "createddate >= '2023-01-01' and createddate < '2024-01-01'");
const inspections = await rows("inspections", "4pt5-3vv4", "globalid,servicerequestglobalid,inspectionstatus,createddate,inspectiondate,closeddate", `${YEARS} and servicerequestglobalid is not null`);
const orders = await rows("orders", "bdjm-n7q4", "globalid,inspectionglobalid,wotype,wostatus,woentity,createddate,closeddate,actualfinishdate", `${YEARS} and inspectionglobalid is not null`);

const day = (stamp) => stamp.slice(0, 10);
const id = (text) => text.replace(/[{}]/g, "").toUpperCase();
/** The record stops with 2023, as an export made on New Year's Eve would. */
const seen = (date) => (date && date < "2024-01-01" ? date : "");

const inspected = new Map();
const requestOf = new Map();
for (const inspection of inspections) {
  const request = id(inspection.servicerequestglobalid);
  const date = day(inspection.inspectiondate || inspection.createddate);
  requestOf.set(id(inspection.globalid), request);
  if (!inspected.has(request) || date < inspected.get(request)) inspected.set(request, date);
}
const finished = new Map();
for (const order of orders) {
  const request = requestOf.get(id(order.inspectionglobalid));
  const date = day(order.actualfinishdate || order.closeddate);
  if (!request || !date || /cancel/i.test(order.wostatus)) continue;
  if (!finished.has(request) || date > finished.get(request)) finished.set(request, date);
}

const table = requests
  .filter((request) => request.boroughcode === BOROUGH && request.srcategory === CATEGORY)
  // Closed without a visit: it was never in line for an inspector.
  .filter((request) => inspected.has(id(request.globalid)) || !seen(day(request.closeddate)))
  .map((request) => [day(request.createddate), seen(inspected.get(id(request.globalid))), seen(finished.get(id(request.globalid)))])
  .sort((left, right) => (left.join() < right.join() ? -1 : 1));
const csv = `reported,inspected,crew finished\n${table.map((row) => row.join(",")).join("\n")}\n`;
const target = path.join(import.meta.dirname, "..", "data", "nyc-tree-hazards-2023.csv");
await writeFile(target, csv);
console.log(`${table.length} requests, ${table.filter((row) => row[1]).length} inspected, ${table.filter((row) => row[2]).length} finished`);
console.log("sha256", createHash("sha256").update(csv).digest("hex"));
