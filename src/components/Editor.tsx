"use client";

import { type DragEvent, useRef, useState } from "react";

import { type Finished, FILE_LIMIT, parseArrivals } from "@/engine/arrivals.ts";
import { DAY_NAMES, WEEKDAYS, isOpen } from "@/engine/calendar.ts";
import { type Line, type Step, type Unit, CAPACITY_RANGE, HANDS_RANGE, NAME_LENGTH, STEP_COUNT, normalizeLine } from "@/engine/line.ts";
import { periodDays } from "@/engine/simulate.ts";
import { dateOf, days, moment, number, openDaysText, plural } from "@/engine/words.ts";

type Row = { name: string; capacity: string; hands: string; visits: string; open: number };
const rowOf = (step: Step): Row => ({ name: step.name, capacity: String(step.capacity), hands: String(step.hands), visits: String(Math.round(step.visits * 100)), open: step.open });
const stepOf = (row: Row) => ({ name: row.name, capacity: row.capacity, hands: row.hands || 1, visits: row.visits === "" ? 1 : Number(row.visits) / 100, open: row.open });
const arrivalsText = (line: Line) => line.arrivals.map((count, index) => (line.start ? `${dateOf(line, index * periodDays(line))},${count}` : count)).join("\n");
const VARIATIONS = [
  [0, "All the same size"],
  [0.5, "Fairly alike"],
  [1, "Mixed"],
  [1.5, "Wildly different"],
] as const;

/** Remounted (by key) when the line is replaced from outside, so its drafts never go stale. */
export default function Editor({ line, modelSlow, isExample, onChange, onExample }: { line: Line; modelSlow: number; isExample: boolean; onChange: (line: Line, fresh: boolean) => void; onExample: () => void }) {
  const [rows, setRows] = useState(() => line.steps.map(rowOf));
  const [text, setText] = useState(() => arrivalsText(line));
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const commit = (next: Partial<Omit<Line, "steps">> & { rows?: Row[] }, fresh = false) => {
    const changed = normalizeLine({ ...line, ...next, steps: (next.rows ?? rows).map(stepOf) });
    if (changed) onChange(changed, fresh);
  };
  const edit = (index: number, change: Partial<Row>) => {
    const next = rows.map((row, at) => (at === index ? { ...row, ...change } : row));
    setRows(next);
    commit({ rows: next });
  };
  const replaceRows = (next: Row[]) => {
    setRows(next);
    commit({ rows: next });
  };
  const load = (source: string, unit: Unit) => {
    const parsed = parseArrivals(source, unit);
    if ("error" in parsed) {
      setMessage({ text: parsed.error, bad: true });
      return false;
    }
    commit({ arrivals: parsed.arrivals, start: parsed.start, unit }, true);
    setFinished(parsed.finished);
    const total = parsed.arrivals.reduce((sum, count) => sum + count, 0);
    setMessage({
      text: `Loaded ${plural(total, "item")} over ${plural(parsed.arrivals.length, unit)}${parsed.start ? `, from ${moment(parsed, 0)}` : ""}.${parsed.skipped ? ` Skipped ${plural(parsed.skipped, "row")} with no count or date.` : ""}`,
    });
    return true;
  };
  const read = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > FILE_LIMIT) return setMessage({ text: "That file is over 20 MB. Export only the created and finished columns.", bad: true });
    const source = await chosen.text();
    if (load(source, line.unit)) setText(source.length > 200_000 ? "" : source);
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void read(event.dataTransfer.files[0]);
  };
  const useMeasured = () => {
    if (!finished) return;
    const next = rows.map((row, index) => (index === rows.length - 1 ? { ...row, capacity: String(finished.perOpenDay), open: finished.open } : row));
    setRows(next);
    commit({ rows: next, unit: "day" });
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
                <input id={`step-name-${index}`} value={row.name} maxLength={NAME_LENGTH} autoComplete="off" onChange={(event) => edit(index, { name: event.target.value })} />
              </label>
              <label>
                <span>Finishes a {line.unit}</span>
                <input id={`step-capacity-${index}`} type="number" inputMode="decimal" min={CAPACITY_RANGE[0]} max={CAPACITY_RANGE[1]} step="any" value={row.capacity} aria-invalid={!(Number(row.capacity) > 0) || undefined} onChange={(event) => edit(index, { capacity: event.target.value })} />
              </label>
              <label>
                <span>Worked on at once</span>
                <input type="number" inputMode="numeric" min={HANDS_RANGE[0]} max={HANDS_RANGE[1]} value={row.hands} onChange={(event) => edit(index, { hands: event.target.value })} />
              </label>
              <label>
                <span>% that need it</span>
                <input type="number" inputMode="numeric" min={1} max={100} value={row.visits} onChange={(event) => edit(index, { visits: event.target.value })} />
              </label>
              <div className="week" role="group" aria-label={`Days ${row.name || `step ${index + 1}`} runs`}>
                {DAY_NAMES.map((weekday, day) => (
                  <button key={weekday} type="button" aria-pressed={isOpen(row.open, day)} aria-label={weekday} onClick={() => edit(index, { open: row.open ^ (1 << day) || row.open })}>
                    {weekday[0]}
                  </button>
                ))}
              </div>
              <button type="button" className="plain" aria-label={`Remove ${row.name || `step ${index + 1}`}`} disabled={rows.length <= STEP_COUNT[0]} onClick={() => replaceRows(rows.filter((_, at) => at !== index))}>
                Remove
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="solid" disabled={rows.length >= STEP_COUNT[1]} onClick={() => replaceRows([...rows, { name: `Step ${rows.length + 1}`, capacity: rows.at(-1)?.capacity ?? "1", hands: "1", visits: "100", open: WEEKDAYS }])}>
          Add a step
        </button>
        <fieldset className="choices">
          <legend>How different are the jobs in size?</legend>
          {VARIATIONS.map(([value, name]) => (
            <button key={value} type="button" aria-pressed={Math.abs(line.variation - value) < 0.13} onClick={() => commit({ variation: value })}>
              {name}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="intake" data-over={over || undefined} onDragOver={(event) => (event.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
        <h3>
          <label htmlFor="arrivals">Work that arrived</label>
        </h3>
        <p id="arrivals-help">
          Drop a CSV export from Jira, Linear or GitHub here and I&rsquo;ll find the created and finished dates. Or paste one count per line, dated counts like <code>2026-03-02,14</code>, or a column of dates. Nothing leaves this tab.
        </p>
        <textarea id="arrivals" rows={9} spellCheck={false} aria-describedby="arrivals-help" value={text} onChange={(event) => setText(event.target.value)} />
        <div className="actions">
          <button type="button" className="solid" onClick={() => load(text, line.unit)}>
            Run these arrivals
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
        <div className="choices" role="group" aria-label="Count arrivals and capacity per">
          {(["day", "week"] as const).map((unit) => (
            <button key={unit} type="button" aria-pressed={line.unit === unit} onClick={() => load(text, unit) || commit({ unit })}>
              Count per {unit}
            </button>
          ))}
        </div>
        <p className="status" role="status" data-bad={message?.bad || undefined}>
          {message?.text}
        </p>
        {finished && (
          <div className="measured">
            <p>
              {number(finished.count)} of them have finish dates. 85 in 100 took {days(finished.p85)} or less; this model says {days(modelSlow)}. If yours is much longer, the rest is time no step here accounts for, such as waiting on someone outside the line.
            </p>
            <p>
              Finishes land on {openDaysText(finished.open)}, up to {number(finished.perOpenDay)} on a busy day.
            </p>
            <button type="button" className="solid" onClick={useMeasured}>
              Use that for {rows.at(-1)?.name || "the last step"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
