// The worked example: CAPEX & SOCS purchase-order lines from the BPI Challenge 2019 log,
// counted per day by scripts/derive-bpi2019.mjs. Everything about a step is measured from
// those counts: the weekdays it runs on, what it finishes on a busy one of those days, and
// the share of the year's lines that reached it.
import { busyDay, openDaysOf, parseDay } from "./arrivals.ts";
import { isOpen } from "./calendar.ts";
import { type Line, normalizeLine } from "./line.ts";

export const EXAMPLE_FILE = "bpi2019-capex-socs-daily.2026-10-23.csv";
export const EXAMPLE_STEPS = [
  ["goods_received", "Goods receipt"],
  ["invoices_received", "Invoice receipt"],
  ["invoices_cleared", "Invoice clearing"],
];

export function exampleLine(csv: string): Line {
  const [header, ...rows] = csv.trim().split("\n").map((row) => row.split(","));
  const days = rows.map((row) => parseDay(row[0])!);
  const column = (name: string) => rows.map((row) => Number(row[header.indexOf(name)]));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const arrivals = column("po_lines_created");
  const line = normalizeLine({
    steps: EXAMPLE_STEPS.map(([key, name]) => {
      const counts = column(key);
      const open = openDaysOf(new Map(days.map((day, index) => [day, counts[index]])), days[0], days.at(-1)!);
      return {
        name,
        open,
        capacity: busyDay(counts.filter((_, index) => isOpen(open, (days[index] + 3) % 7))),
        visits: sum(counts) / sum(arrivals),
      };
    }),
    arrivals,
    unit: "day",
    start: rows[0][0],
  });
  if (!line) throw new Error("The example CSV does not describe a runnable line.");
  return line;
}
