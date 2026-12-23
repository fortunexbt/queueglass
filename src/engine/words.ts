// Every sentence built from results. Kept out of the components so the tests can read them.
import { DAY_NAMES, EVERY_DAY, type OpenDays, WEEKDAYS, isOpen, openDaysPerWeek } from "./calendar.ts";
import { formatDay, parseDay } from "./arrivals.ts";
import { type Traits, rangeOf } from "./infer.ts";
import { type Line } from "./line.ts";
import { type Backtest, failed } from "./record.ts";
import { periodDays } from "./simulate.ts";
import { type Change, type Lever, type Study, CAPACITY_STEP, applyChange, rankLevers, worthOf } from "./study.ts";

export const number = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: value < 10 ? 1 : 0 });
export const plural = (count: number, word: string) => `${number(count)} ${word}${count === 1 ? "" : "s"}`;

/** A length of time, never more precise than the model deserves. */
export function days(value: number) {
  if (value < 0.05) return "almost no time";
  const shown = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return `${number(shown)} day${shown === 1 ? "" : "s"}`;
}

const listed = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

export function openDaysText(open: OpenDays) {
  if (open === EVERY_DAY) return "every day";
  if (open === WEEKDAYS) return "Monday to Friday";
  return listed(DAY_NAMES.filter((_, weekday) => isOpen(open, weekday)).map((name) => `${name}s`));
}

const dateText = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });

/** The calendar date of a moment in the replay, or null when the line has no start date. */
export function dateOf(line: Pick<Line, "start">, time: number) {
  const first = line.start ? parseDay(line.start) : null;
  return first === null ? null : formatDay(first + Math.floor(time));
}

/** "Wed 31 Oct 2018", or "day 12" for a line entered as plain counts. */
export function moment(line: Pick<Line, "start">, time: number, year = true) {
  const date = dateOf(line, time);
  if (!date) return `day ${Math.floor(time) + 1}`;
  return dateText(date, { weekday: "short", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) }).replace(",", "");
}

export const perUnit = (line: Pick<Line, "unit">) => (line.unit === "week" ? "a week" : "a day");

/** A change as an instruction, with the numbers it would set. */
export function changeText(line: Line, change: Change) {
  if (change.kind === "alike") return "Break big jobs up so sizes vary half as much";
  if (change.kind === "even") return "Take in the same work evenly through each week";
  const step = line.steps[change.step];
  if (change.kind === "away") return `Shorten the outside wait before ${step.name} by 10%`;
  const after = applyChange(line, change).steps[change.step];
  if (change.kind === "days") {
    const amount = line.unit === "week" ? "the same weekly amount" : `${number(after.capacity)} a day instead of ${number(step.capacity)}, the same weekly amount`;
    return `Run ${step.name} on ${openDaysText(after.open)}, ${amount}`;
  }
  return `Give ${step.name} ${Math.round((CAPACITY_STEP - 1) * 100)}% more capacity`;
}

export type Verdict = { title: string; detail: string; step: number; lever: Lever | null };

/** Chances as people say them. Never certain: the runs are only so many. */
export function odds({ helped, runs }: Pick<Lever, "helped" | "runs">) {
  return `${helped} in ${runs}`;
}

/** Mean days an item spends in the whole line, by what it is waiting for. */
export function whereTimeGoes(line: Line, study: Study) {
  const total = { all: 0, away: 0, closed: 0, queued: 0 };
  for (const [index, step] of study.steps.entries()) {
    const { visits } = line.steps[index];
    total.all += step.days * visits;
    // Work in hand counts with time away: neither gets shorter because more people are waiting to help.
    total.away += (step.away + step.worked) * visits;
    total.closed += step.closed * visits;
    total.queued += (step.queued + step.blocked) * visits;
  }
  return total;
}

/** One sentence on what is slow, and one on the single change with the best odds. */
export function verdict(line: Line, study: Study, levers: Lever[], tests: (Backtest | null)[] = [], inferred = false): Verdict {
  const broken = tests.findIndex((test) => test && failed(test));
  if (broken >= 0) {
    const { model, resample } = tests[broken]!;
    return {
      title: `I can't explain ${line.steps[broken].name}.`,
      detail: `On later items I hadn't seen, the line I worked out was ${days(model)} off. Just reusing past times is ${days(resample)} off. Usually that means people are sent there when it gets busy, or they share their time with work that isn't in these dates. Don't act on the changes below.`,
      step: broken,
      lever: null,
    };
  }
  const { p85 } = study.spread;
  const { steps } = study;
  const worst = (score: (index: number) => number) => steps.reduce((most, _, index) => (score(index) > score(most) ? index : most), 0);
  const slowest = worst((index) => steps[index].days * line.steps[index].visits);
  const fullest = worst((index) => steps[index].load);
  const time = whereTimeGoes(line, study);
  const worth = worthOf(p85);
  // Job sizes are the least certain thing here, so that change only leads when nothing else helps.
  const helpful = rankLevers(levers).filter(({ helped, runs }) => helped >= runs / 2);
  const lever = helpful.find(({ change }) => change.kind !== "alike") ?? helpful[0] ?? null;
  const hiring = levers.filter(({ change }) => change.kind === "capacity").sort((a, b) => b.helped - a.helped || b.saved - a.saved)[0];
  const futile = hiring && hiring.helped < hiring.runs / 4;
  const outcome = lever && `saves the slow items ${days(lever.saved)}, in ${lever.helped} of ${inferred ? `the ${lever.runs} lines that fit the dates` : `${lever.runs} runs`}`;

  if (steps[fullest].load >= 1) {
    const step = line.steps[fullest];
    return {
      title: `${step.name} gets more work than it can finish.`,
      detail: `It is asked for ${number(step.capacity * steps[fullest].load)} ${perUnit(line)} and finishes ${number(step.capacity)}, so the pile grows for as long as work keeps coming.`,
      step: fullest,
      lever: rankLevers(levers).find(({ change }) => "step" in change && change.step === fullest) ?? null,
    };
  }
  if (!lever) {
    return { title: "Nothing is stuck.", detail: `Every step keeps up. 85 items in 100 are through in ${days(p85)}, and no single change I tried is likely to save ${days(worth)}.`, step: slowest, lever: null };
  }
  const { change } = lever;
  const step = "step" in change ? change.step : slowest;
  const { name, open } = line.steps[step];
  if (futile && time.away > time.all * 0.6) {
    return {
      title: "Adding people won't speed this up.",
      detail: `Of the ${days(time.all)} an average item takes, only ${days(time.closed + time.queued)} ${time.closed + time.queued >= 0.95 && time.closed + time.queued < 1.05 ? "is" : "are"} spent waiting for a turn. The rest is out of your team's hands or already in them. ${changeText(line, change)} and it ${outcome}.`,
      step,
      lever,
    };
  }
  if (change.kind === "days") {
    return { title: `${name} only runs on ${openDaysText(open)}, so everything waits for it.`, detail: `Spread the same weekly amount over ${openDaysText(change.open)} and it ${outcome}.${futile ? " More capacity on the same days does next to nothing." : ""}`, step, lever };
  }
  if (change.kind === "even") return { title: `Work lands in bursts, and ${name} can't swallow them.`, detail: `Taking the same work in evenly through each week ${outcome}.`, step, lever };
  if (change.kind === "alike") return { title: `A few big jobs hold up everything behind them at ${name}.`, detail: `Breaking them up so sizes vary half as much ${outcome}.`, step, lever };
  if (change.kind === "away") return { title: `Most of the wait before ${name} is out of your hands.`, detail: `Shortening it by 10% ${outcome}.`, step, lever };
  return { title: `${name} is where work gets stuck.`, detail: `10% more capacity there ${outcome}.`, step, lever };
}

/** What the model leaves on the table for one step, in plain words. */
export function stepText(line: Line, study: Study, index: number) {
  const step = line.steps[index];
  const { load, days: spent, away, closed, queued, blocked } = study.steps[index];
  const parts: string[] = [`Items spend ${days(spent)} here on average.`];
  const reasons = [
    [away, `out of anyone's hands`],
    [closed, `waiting for it to open`],
    [queued, `in the queue`],
    [blocked, `held up by the full step after it`],
  ] as const;
  const [most, why] = [...reasons].sort((left, right) => right[0] - left[0])[0];
  if (most > 0.05 && spent > 0.1) parts.push(`${days(most)} of that is ${why}.`);
  parts.push(`It is ${Math.round(load * 100)}% busy while open${openDaysPerWeek(step.open) < 7 ? ` (${openDaysText(step.open)})` : ""}.`);
  return parts.join(" ");
}

/** What the draws say about a step, each on a scale that starts at nothing. */
export function traitTexts(line: Line, index: number, draws: Traits[]) {
  const { open } = line.steps[index];
  const row = (name: string, key: Exclude<keyof Traits, "shape">, say: (value: number) => string, least: number) => {
    const { low, middle, high } = rangeOf(draws, key);
    const most = Math.max(least, high * 1.15);
    const between = say(low) === say(high) ? "" : `, between ${say(low)} and ${say(high)}`;
    return { name, text: `${say(middle)}${between}`, ticks: draws.map((draw) => Math.min(1, draw[key] / most)), from: say(0), to: say(most) };
  };
  return [
    row(`Can finish on an open day (${openDaysText(open)})`, "capacity", number, 1),
    row("Worked on at once", "hands", number, 2),
    row("Out of anyone's hands, half the time longer than", "away", (value) => (value < 0.05 ? "0 days" : days(value)), 1),
  ];
}

/** The held-out test in a sentence. It says so when the usual way did better. */
export function checkText(check: Backtest | null) {
  if (!check) return "There weren't enough later items to test this step on.";
  const { scored, covered, model, resample } = check;
  const inside = Math.round(covered * 100);
  const [mine, usual] = [number(model), number(resample)];
  if (failed(check)) return `Checked on ${number(scored)} later items it hadn't seen, this step failed: its forecasts were ${days(model)} off on average, and just reusing past times gets ${days(resample)}. Don't trust what it says here.`;
  const compared = mine === usual ? `the same as reusing past times, ${mine} days` : model < resample ? `${mine} days. Reusing past times, the usual way, gets ${usual}` : `${mine} days. Reusing past times, the usual way, does better here at ${usual}`;
  return `Checked on ${number(scored)} later items it hadn't seen: ${inside}% landed in the range it gave 80% odds. Its average forecast error was ${compared}.`;
}

export const replayDays = (line: Line) => line.arrivals.length * periodDays(line);
