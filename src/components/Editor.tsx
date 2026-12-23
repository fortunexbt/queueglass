"use client";

import { type DragEvent, useRef, useState } from "react";

import { FILE_LIMIT, parseArrivals } from "@/engine/arrivals.ts";
import { DAY_NAMES, WEEKDAYS, isOpen } from "@/engine/calendar.ts";
import { type Line, type Step, type Unit, CAPACITY_RANGE, AWAY_RANGE, HANDS_RANGE, NAME_LENGTH, STEP_COUNT, normalizeLine } from "@/engine/line.ts";
import { periodDays } from "@/engine/simulate.ts";
import { type Dated } from "@/engine/record.ts";
import { dateOf, moment, plural } from "@/engine/words.ts";

type Row = { name: string; capacity: string; hands: string; visits: string; away: string; open: number; rest: Pick<Step, "variation" | "awaySpread"> };
const rowOf = (step: Step): Row => ({ name: step.name, capacity: String(step.capacity), hands: String(step.hands), visits: String(Math.round(step.visits * 100)), away: String(step.away), open: step.open, rest: { variation: step.variation, awaySpread: step.awaySpread || 0.6 } });
const stepOf = (row: Row) => ({ ...row.rest, name: row.name, away: row.away || 0, capacity: row.capacity, hands: row.hands || 1, visits: row.visits === "" ? 1 : Number(row.visits) / 100, open: row.open });
const arrivalsText = (line: Line) => line.arrivals.map((count, index) => (line.start ? `${dateOf(line, index * periodDays(line))},${count}` : count)).join("\n");
const VARIATIONS = [
  [0, "All the same size"],
  [0.5, "Fairly alike"],
  [1, "Mixed"],
  [1.5, "Wildly different"],
] as const;

type Props = {
  line: Line;
  isExample: boolean;
  onChange: (line: Line) => void;
  /** Different work altogether, not a change to this line. */
  onReplace: (line: Line) => void;
  onDates: (dated: Dated) => void;
  onExample: () => void;
};

/** Remounted (by key) when the line is replaced from outside, so its drafts never go stale. */
export default function Editor({ line, isExample, onChange, onReplace, onDates, onExample }: Props) {
  const [rows, setRows] = useState(() => line.steps.map(rowOf));
  const [text, setText] = useState(() => arrivalsText(line));
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const edit = (next: Row[], unit = line.unit) => {
    setRows(next);
    const changed = normalizeLine({ ...line, unit, steps: next.map(stepOf) });
    // A line with a step more or less is another line, and what was inferred no longer fits it.
    if (changed) (changed.steps.length === line.steps.length ? onChange : onReplace)(changed);
  };
  const editRow = (index: number, change: Partial<Row>) => edit(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  const load = (source: string, unit: Unit) => {
    const parsed = parseArrivals(source, unit);
    if ("error" in parsed) {
      setMessage({ text: parsed.error, bad: true });
      return false;
    }
    const total = parsed.arrivals.reduce((sum, count) => sum + count, 0);
    const skipped = parsed.skipped ? ` Skipped ${plural(parsed.skipped, "row")} with no count or date.` : "";
    if (parsed.dated) {
      setMessage({ text: `Found ${parsed.dated.names.join(", ")} on ${plural(parsed.dated.rows.length, "item")}.${skipped}` });
      onDates(parsed.dated);
      return true;
    }
    const next = normalizeLine({ ...line, arrivals: parsed.arrivals, start: parsed.start, unit });
    if (next) onReplace(next);
    setMessage({ text: `Loaded ${plural(total, "item")} over ${plural(parsed.arrivals.length, unit)}${parsed.start ? `, from ${moment(parsed, 0)}` : ""}.${skipped}` });
    return true;
  };
  const read = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > FILE_LIMIT) return setMessage({ text: "That file is over 20 MB. Export only the date columns.", bad: true });
    const source = await chosen.text();
    if (load(source, line.unit)) setText(source.length > 200_000 ? "" : source);
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void read(event.dataTransfer.files[0]);
  };
  return (
    <div className="editor">
      <div className="steps">
        <h3>Steps, in order</h3>
        <ol>
          {rows.map((row, index) => (
            <li key={index}>
              <label className="wide">
                <span>Name</span>
                <input id={`step-name-${index}`} value={row.name} maxLength={NAME_LENGTH} autoComplete="off" onChange={(event) => editRow(index, { name: event.target.value })} />
              </label>
              <label>
                <span>Finishes a {line.unit}</span>
                <input id={`step-capacity-${index}`} type="number" inputMode="decimal" min={CAPACITY_RANGE[0]} max={CAPACITY_RANGE[1]} step="any" value={row.capacity} aria-invalid={!(Number(row.capacity) > 0) || undefined} onChange={(event) => editRow(index, { capacity: event.target.value })} />
              </label>
              <label>
                <span>Worked on at once</span>
                <input type="number" inputMode="numeric" min={HANDS_RANGE[0]} max={HANDS_RANGE[1]} value={row.hands} onChange={(event) => editRow(index, { hands: event.target.value })} />
              </label>
              <label>
                <span>% that need it</span>
                <input type="number" inputMode="numeric" min={1} max={100} value={row.visits} onChange={(event) => editRow(index, { visits: event.target.value })} />
              </label>
              <label>
                <span>Days out of your hands</span>
                <input type="number" inputMode="decimal" min={AWAY_RANGE[0]} max={AWAY_RANGE[1]} step="any" value={row.away} onChange={(event) => editRow(index, { away: event.target.value })} />
              </label>
              <div className="week" role="group" aria-label={`Days ${row.name || `step ${index + 1}`} runs`}>
                {DAY_NAMES.map((weekday, day) => (
                  <button key={weekday} type="button" aria-pressed={isOpen(row.open, day)} aria-label={weekday} onClick={() => editRow(index, { open: row.open ^ (1 << day) || row.open })}>
                    {weekday[0]}
                  </button>
                ))}
              </div>
              <button type="button" className="plain" aria-label={`Remove ${row.name || `step ${index + 1}`}`} disabled={rows.length <= STEP_COUNT[0]} onClick={() => edit(rows.filter((_, at) => at !== index))}>
                Remove
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="solid" disabled={rows.length >= STEP_COUNT[1]} onClick={() => edit([...rows, { name: `Step ${rows.length + 1}`, capacity: rows.at(-1)?.capacity ?? "1", hands: "1", visits: "100", away: "0", open: WEEKDAYS, rest: { variation: 1, awaySpread: 0.6 } }])}>
          Add a step
        </button>
        <fieldset className="choices">
          <legend>How different are the jobs in size?</legend>
          {VARIATIONS.map(([value, name]) => (
            <button key={value} type="button" aria-pressed={line.steps.every((step) => Math.abs(step.variation - value) < 0.13)} onClick={() => edit(rows.map((row) => ({ ...row, rest: { ...row.rest, variation: value } })))}>
              {name}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="intake" data-over={over || undefined} onDragOver={(event) => (event.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
        <h3>
          <label htmlFor="arrivals">Your dates</label>
        </h3>
        <p id="arrivals-help">
          Drop an export from Jira, Linear or GitHub here. A created and a closed date on each item is enough to work the line out, and every date in between adds a step. Without closing dates, paste counts like <code>2026-03-02,14</code> and describe the steps yourself. Nothing leaves this tab.
        </p>
        <textarea id="arrivals" rows={9} spellCheck={false} aria-describedby="arrivals-help" value={text} onChange={(event) => setText(event.target.value)} />
        <div className="actions">
          <button type="button" className="solid" onClick={() => load(text, line.unit)}>
            Work it out
          </button>
          <button type="button" className="plain" onClick={() => file.current?.click()}>
            Choose a file
          </button>
          <input ref={file} type="file" accept=".csv,.tsv,.txt,.json" hidden onChange={(event) => void read(event.target.files?.[0])} />
          {!isExample && (
            <button type="button" className="plain" onClick={onExample}>
              Back to the example
            </button>
          )}
        </div>
        <div className="choices" role="group" aria-label="Count arrivals and capacity per day or week">
          {(["day", "week"] as const).map((unit) => (
            <button key={unit} type="button" aria-pressed={line.unit === unit} onClick={() => load(text, unit) || edit(rows, unit)}>
              Count per {unit}
            </button>
          ))}
        </div>
        <p className="status" role="status" data-bad={message?.bad || undefined}>
          {message?.text}
        </p>
      </div>
    </div>
  );
}
