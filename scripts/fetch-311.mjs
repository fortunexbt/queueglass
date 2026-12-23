// Download the created and closed dates behind the benchmark, straight from NYC Open Data.
//
//   node scripts/fetch-311.mjs <folder>
//
// Source: "311 Service Requests from 2020 to Present", dataset erm2-nwe9, City of New York.
// Only the two dates are requested. The streams follow a rule fixed before any was scored:
// every agency, complaint type and borough with 400 to 3,500 requests created in 2023 that
// took between 2 and 60 days to close on average.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { query } from "./nyc.mjs";

const DATASET = "erm2-nwe9";
const YEAR = "created_date >= '2023-01-01' and created_date < '2024-01-01'";
const folder = process.argv[2];
if (!folder) throw new Error("Say where to put the files: node scripts/fetch-311.mjs <folder>");
await mkdir(folder, { recursive: true });

const fields = (row) => row.match(/"([^"]*)"|[^,]+/g)?.map((cell) => cell.replaceAll('"', "")) ?? [];
const quoted = (text) => "'" + text.replaceAll("'", "''") + "'";

const list = await query(DATASET, {
  select: "agency,complaint_type,borough,count(*) as n,avg(date_diff_d(closed_date,created_date)) as days",
  where: YEAR,
  group: "agency,complaint_type,borough",
  having: "n >= 400 and n <= 3500",
  order: "agency,complaint_type,borough",
  limit: 5000,
});
const streams = list
  .trim()
  .split("\n")
  .slice(1)
  .map(fields)
  .map(([agency, complaint, borough, count, days]) => ({ agency, complaint, borough, count: Number(count), days: Number(days) }))
  .filter(({ days, borough }) => days >= 2 && days <= 60 && borough !== "Unspecified");
await writeFile(path.join(folder, "streams.json"), JSON.stringify(streams, null, 1));
console.log(`${streams.length} streams`);

for (const [index, { agency, complaint, borough }] of streams.entries()) {
  const file = path.join(folder, `${index}.csv`);
  if (existsSync(file)) continue;
  const where = [YEAR, `agency = ${quoted(agency)}`, `complaint_type = ${quoted(complaint)}`, `borough = ${quoted(borough)}`].join(" and ");
  await writeFile(file, await query(DATASET, { select: "created_date,closed_date", where, order: "created_date", limit: 10_000 }));
  if (index % 10 === 0) console.log(index, agency, complaint, borough);
}
console.log("done");
