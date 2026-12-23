// Every sentence built from results. Kept out of the components so the tests can read them.
import { DAY_NAMES, EVERY_DAY, type OpenDays, WEEKDAYS, isOpen, openDaysPerWeek } from "./calendar.ts";
import { formatDay, parseDay } from "./arrivals.ts";
import { type Line } from "./line.ts";
import { periodDays } from "./simulate.ts";
import { type Change, type Lever, type Study, CAPACITY_STEP, applyChange, rankLevers } from "./study.ts";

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
  const after = applyChange(line, change).steps[change.step];
  if (change.kind === "days") {
    const amount = line.unit === "week" ? "the same weekly amount" : `${number(after.capacity)} a day instead of ${number(step.capacity)}, the same weekly amount`;
    return `Run ${step.name} on ${openDaysText(after.open)}, ${amount}`;
  }
  return `Raise ${step.name} by ${Math.round((CAPACITY_STEP - 1) * 100)}%, from ${number(step.capacity)} to ${number(after.capacity)} ${perUnit(line)}`;
}

export type Verdict = { title: string; detail: string; step: number; lever: Lever | null };

/** One sentence on what is slow, and one on the single change that helps most. */
export function verdict(line: Line, study: Study, levers: Lever[]): Verdict {
  const { p85 } = study.spread;
  const slowest = study.steps.reduce((worst, step, index) => (step.days * line.steps[index].visits > study.steps[worst].days * line.steps[worst].visits ? index : worst), 0);
  const swamped = study.steps.reduce((worst, step, index) => (step.load > study.steps[worst].load ? index : worst), 0);
  if (study.steps[swamped].load >= 1) {
    const step = line.steps[swamped];
    const needed = step.capacity * study.steps[swamped].load;
    return {
      title: `${step.name} gets more work than it can finish.`,
      detail: `It is asked for ${number(needed)} ${perUnit(line)} and finishes ${number(step.capacity)}, so the pile grows for as long as work keeps coming.`,
      step: swamped,
      lever: rankLevers(levers).find((lever) => "step" in lever.change && lever.change.step === swamped) ?? null,
    };
  }
  // Job sizes are assumed, not measured, so that lever only leads when nothing measured does.
  const worthwhile = rankLevers(levers).filter(({ saved, margin }) => saved >= Math.max(0.1, p85 * 0.03) && saved > margin);
  const lever = worthwhile.find(({ change }) => change.kind !== "alike") ?? worthwhile[0];
  if (!lever) {
    return {
      title: "Nothing is stuck.",
      detail: `Every step keeps up. 85 items in 100 are through in ${days(p85)}, and no single change I tried makes a real difference.`,
      step: slowest,
      lever: null,
    };
  }
  const { change } = lever;
  const at = "step" in change ? change.step : slowest;
  const { name, open } = line.steps[at];
  const outcome = `slow items are through in ${days(lever.spread.p85)} instead of ${days(p85)}`;
  const capacity = Math.max(...levers.filter((other) => other.change.kind === "capacity").map((other) => other.saved));
  const instead = capacity < lever.saved / 4 ? ` Adding 10% capacity to any one step saves ${days(Math.max(0, capacity))}.` : "";
  if (change.kind === "days") {
    return {
      title: `${name} only runs on ${openDaysText(open)}, so everything waits for it.`,
      detail: `Spread the same weekly amount over ${openDaysText(change.open)} and ${outcome}.${instead}`,
      step: at,
      lever,
    };
  }
  if (change.kind === "even") {
    return { title: `Work lands in bursts, and ${name} can't swallow them.`, detail: `Take the same work in evenly through each week and ${outcome}.${instead}`, step: at, lever };
  }
  if (change.kind === "alike") {
    return { title: `A few big jobs hold up everything behind them at ${name}.`, detail: `Break them up so sizes vary half as much and ${outcome}.${instead}`, step: at, lever };
  }
  return { title: `${name} is where work gets stuck.`, detail: `Give it 10% more capacity and ${outcome}.`, step: at, lever };
}

/** What the model leaves on the table for one step, in plain words. */
export function stepText(line: Line, study: Study, index: number) {
  const step = line.steps[index];
  const { load, days: spent, closed, queued, blocked } = study.steps[index];
  const parts: string[] = [`Items spend ${days(spent)} here on average.`];
  const reasons = [
    [closed, `waiting for it to open`],
    [queued, `in the queue`],
    [blocked, `held up by the full step after it`],
  ] as const;
  const [most, why] = [...reasons].sort((left, right) => right[0] - left[0])[0];
  if (most > 0.05 && spent > 0.1) parts.push(`${days(most)} of that is ${why}.`);
  parts.push(`It is ${Math.round(load * 100)}% busy while open${openDaysPerWeek(step.open) < 7 ? ` (${openDaysText(step.open)})` : ""}.`);
  return parts.join(" ");
}

export const replayDays = (line: Line) => line.arrivals.length * periodDays(line);
