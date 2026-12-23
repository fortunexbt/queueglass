"use client";

import { type Line } from "@/engine/line.ts";
import { type Forecast } from "@/engine/study.ts";
import { dateOf, moment, number } from "@/engine/words.ts";

/** One tube a day, filled to the chance that everything is done by the end of it. */
export default function ForecastRack({ line, day, waiting, extra, result, busy, onExtra }: { line: Line; day: number; waiting: number; extra: number; result: Forecast; busy: boolean; onExtra: (extra: number) => void }) {
  const first = Math.max(day, result.days[0].day - 1);
  const span = result.days.at(-1)!.day - first + 1;
  const size = Math.max(1, Math.ceil(span / 14));
  const tubes = Array.from({ length: Math.ceil(span / size) }, (_, index) => {
    const last = Math.min(result.days.at(-1)!.day, first + (index + 1) * size - 1);
    return { day: last, chance: last < result.days[0].day ? 0 : result.days[last - result.days[0].day].chance };
  });
  const short = (at: number) => {
    const date = dateOf(line, at);
    if (!date) return [`day`, String(at + 1)];
    const text = (options: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
    return [text({ weekday: "short" }), text({ day: "numeric", month: "short" })];
  };
  const change = (value: number) => onExtra(Math.min(20_000, Math.max(0, Math.round(value) || 0)));

  return (
    <div className="forecast" data-busy={busy || undefined}>
      <p className="ask">
        On {moment(line, day)} there are {number(waiting)} items in the line. If{" "}
        <label>
          <span className="sr-only">Extra items</span>
          <input type="number" inputMode="numeric" min={0} max={20_000} step={10} value={extra} onChange={(event) => change(event.target.valueAsNumber)} />
        </label>{" "}
        more land that day, when is it all done?
      </p>
      <p className="by">
        80% chance by <b>{moment(line, result.p80)}</b>
      </p>
      <div className="rack" role="img" aria-label={`Half a chance by ${moment(line, result.p50)}, 80% by ${moment(line, result.p80)}, 95% by ${moment(line, result.p95)}`}>
        {tubes.map((tube) => {
          const [top, bottom] = short(tube.day);
          return (
            <div key={tube.day} data-past={tube.chance >= 0.8 || undefined}>
              <span className="tube">
                <i style={{ height: `${tube.chance * 100}%` }} />
              </span>
              <b>{Math.round(tube.chance * 100)}%</b>
              <small>
                {top}
                <br />
                {bottom}
              </small>
            </div>
          );
        })}
      </div>
    </div>
  );
}
