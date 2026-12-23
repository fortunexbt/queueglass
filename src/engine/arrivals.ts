// Turns whatever comes out of a tracker into arrivals per period: a column of counts, dated
// counts, a column of dates, a whole CSV export from GitHub, Jira or Linear, or `gh --json`.
import { DAY_NAMES, type OpenDays } from "./calendar.ts";
import { MAX_PERIODS, NAME_LENGTH, STEP_COUNT, type Unit } from "./line.ts";
import { type Dated } from "./record.ts";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_MS = 86_400_000;
export const FILE_LIMIT = 20_000_000;

/** `dated` is there when rows carry more than one date each, which is enough to infer the steps. */
export type Arrivals = { arrivals: number[]; start: string | null; skipped: number; dated: Dated | null };

/**
 * The calendar date at the start of a value, as days since 1970-01-01, or null. Reads ISO
 * dates and timestamps (GitHub, Linear), Jira's 05/Mar/26 and Mar 5, 2026, and JavaScript's
 * "Thu Mar 05 2026". The written date is used as is, with no time zone shift.
 */
export function parseDay(value: string) {
  const text = value.trim().replace(/^"|"$/g, "");
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  const jira = text.match(/^(\d{1,2})[/ -]([A-Za-z]{3})[/ -](\d{4}|\d{2})(?:$|[\s,])/);
  const words = text.match(/^(?:[A-Za-z]{3},? )?([A-Za-z]{3}) (\d{1,2}),? (\d{4})(?:$|[\s,])/);
  let year: number, month: number, day: number;
  if (iso) [year, month, day] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
  else if (jira) [year, month, day] = [Number(jira[3]) + (jira[3].length === 2 ? 2000 : 0), MONTHS.indexOf(jira[2].toLowerCase()), Number(jira[1])];
  else if (words) [year, month, day] = [Number(words[3]), MONTHS.indexOf(words[1].toLowerCase()), Number(words[2])];
  else return null;
  const time = Date.UTC(year, month, day);
  const check = new Date(time);
  return check.getUTCMonth() === month && check.getUTCDate() === day ? time / DAY_MS : null;
}

export const formatDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Rows of cells. Quoted cells may hold separators, doubled quotes and line breaks. */
export function parseTable(text: string): string[][] {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const separator = ["\t", ";", ","].find((mark) => firstLine.includes(mark)) ?? (/\t/.test(text) ? "\t" : ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let at = 0; at <= text.length; at += 1) {
    const mark = text[at];
    if (quoted && mark !== undefined) {
      if (mark !== '"') cell += mark;
      else if (text[at + 1] === '"') cell += text[(at += 1)];
      else quoted = false;
    } else if (mark === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (mark === separator || mark === "\n" || mark === undefined) {
      row.push(cell.trim());
      cell = "";
      if (mark !== separator) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += mark;
  }
  return rows;
}

const plain = (header: string) => header.toLowerCase().replace(/[^a-z]/g, "");
const CREATED = ["created", "createdat", "createddate", "createdon", "datecreated", "opened", "openedat", "reported", "reportedat", "submitted", "submittedat", "requested", "received"];
/** Dates that say nothing about when an item moved on. */
const NOT_EVENTS = /updated|modified|due|target|estimate|synced|viewed|archived|birth|sprint|cycle/;
const COUNT = /^\d+$/;

export function parseArrivals(text: string, unit: Unit): Arrivals | { error: string } {
  const source = text.replace(/^\uFEFF/, "").trim();
  let rows: string[][];
  if (source.startsWith("[")) {
    try {
      const records = JSON.parse(source) as Record<string, unknown>[];
      const keys = [...new Set(records.flatMap((record) => Object.keys(record)))];
      rows = [keys, ...records.map((record) => keys.map((key) => (typeof record[key] === "string" ? record[key] : "")))];
    } catch {
      return { error: "That starts like JSON but doesn't parse. Paste the whole output, from [ to ]." };
    }
  } else rows = parseTable(source);

  const header = (rows[0] ?? []).map(plain);
  const find = (names: string[]) => names.map((name) => header.indexOf(name)).find((index) => index >= 0) ?? -1;
  const created = find(CREATED);

  const counts: number[] = [];
  const dated: [day: number, count: number][] = [];
  let skipped = 0;
  // A header that names the created column settles it. Otherwise go by what each row holds.
  const export_ = created >= 0 && header.length > 1 && rows.slice(1).some((row) => parseDay(row[created] ?? "") !== null && !COUNT.test(row.at(-1) ?? ""));
  for (const row of export_ ? rows.slice(1) : rows) {
    if (export_) {
      const day = parseDay(row[created] ?? "");
      if (day === null) {
        skipped += 1;
        continue;
      }
      dated.push([day, 1]);
      continue;
    }
    const last = row.at(-1) ?? "";
    const day = parseDay(row[0]);
    if (row.length === 1 && COUNT.test(last)) counts.push(Number(last));
    else if (day !== null) dated.push([day, row.length > 1 && COUNT.test(last) ? Number(last) : 1]);
    else skipped += 1;
  }

  if (counts.length && dated.length) return { error: "Paste either plain counts or dated rows, not both." };
  if (!counts.length && !dated.length) return { error: "No counts or dates found. Paste one number per line, a column of dates or a whole CSV export." };
  if (counts.length) {
    if (counts.length > MAX_PERIODS) return { error: `That is ${counts.length} ${unit}s. The limit is ${MAX_PERIODS}.` };
    return { arrivals: counts, start: null, skipped, dated: null };
  }
  const size = unit === "week" ? 7 : 1;
  // Weeks start on Monday; 1970-01-01 was a Thursday.
  const bucket = (day: number) => (unit === "week" ? day - ((day + 3) % 7) : day);
  let earliest = Infinity;
  let latest = -Infinity;
  for (const [day] of dated) {
    earliest = Math.min(earliest, day);
    latest = Math.max(latest, day);
  }
  const first = bucket(earliest);
  const periods = (bucket(latest) - first) / size + 1;
  if (periods > MAX_PERIODS) return { error: `Those dates span ${periods} ${unit}s. The limit is ${MAX_PERIODS}.${unit === "day" ? " Count per week instead." : ""}` };
  const arrivals = new Array<number>(periods).fill(0);
  for (const [day, count] of dated) arrivals[(bucket(day) - first) / size] += count;
  return { arrivals, start: formatDay(first), skipped, dated: export_ ? eventsOf(rows, created) : null };
}

/** The count reached or beaten on one open day in ten: a busy day, not a record. */
export function busyDay(values: number[]) {
  const active = values.filter((value) => value > 0).sort((left, right) => left - right);
  return active[Math.ceil(active.length * 0.9) - 1] ?? 1;
}

/** Weekdays (0 is Monday) on which something happened in at least half of the weeks. */
export function openDaysOf(counts: Map<number, number>, first: number, last: number): OpenDays {
  const weeks = Math.max(1, (last - first + 1) / 7);
  const active = new Array<number>(7).fill(0);
  for (const [day, count] of counts) if (count > 0) active[(day + 3) % 7] += 1;
  let open = 0;
  for (const weekday of DAY_NAMES.keys()) if (active[weekday] >= weeks / 2) open |= 1 << weekday;
  return open || 31;
}

const quantile = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.floor(values.length * share)];

/** Every column that holds an event date, in the order the events usually happen. */
function eventsOf(rows: string[][], created: number): Dated | null {
  const [header, ...body] = rows;
  const parsed = body.map((row) => row.map((cell) => parseDay(cell) ?? -1)).filter((days) => days[created] >= 0);
  const columns = header
    .map((name, column) => {
      const lags = parsed.filter((days) => days[column] >= 0).map((days) => days[column] - days[created]);
      return { name, column, count: lags.length, lag: lags.length ? quantile(lags, 0.5) : 0, days: lags };
    })
    .filter(({ name, column, count, lag }) => column === created || (count >= 40 && lag >= 0 && !NOT_EVENTS.test(plain(name))))
    .sort((a, b) => Number(b.column === created) - Number(a.column === created) || a.lag - b.lag || a.days.reduce((sum, lag) => sum + lag, 0) / a.count - b.days.reduce((sum, lag) => sum + lag, 0) / b.count);
  // Closed and merged, or resolved and done, are often one event under two names.
  const events = columns.filter((event, index) => !columns.slice(0, index).some((earlier) => earlier.column !== created && parsed.filter((days) => days[earlier.column] >= 0 && Math.abs(days[earlier.column] - days[event.column]) <= 0).length > event.count * 0.9)).slice(0, STEP_COUNT[1] + 1);
  if (events.length < 2) return null;
  let first = Infinity;
  let last = -Infinity;
  for (const days of parsed) {
    first = Math.min(first, days[created]);
    for (const { column } of events) last = Math.max(last, days[column]);
  }
  return {
    names: events.map(({ name }) => name.replace(/[_-]?at$/i, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim().replace(/^./, (letter) => letter.toUpperCase()).slice(0, NAME_LENGTH)),
    rows: parsed.map((days) => Int32Array.from(events, ({ column }) => (days[column] >= 0 ? days[column] - first : -1))),
    first,
    end: last - first + 1,
  };
}
