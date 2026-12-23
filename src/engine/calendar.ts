// Open days. Time runs in calendar days from the start of the replay; a step only makes
// progress while it is open. `openTime` counts a step's open days up to a moment, and
// `closingTime` goes back the other way, so a job can start on Friday and finish on Monday.

/** Bit 0 is Monday, bit 6 is Sunday. */
export type OpenDays = number;
export const EVERY_DAY: OpenDays = 127;
export const WEEKDAYS: OpenDays = 31;
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const isOpen = (days: OpenDays, weekday: number) => ((days >> weekday) & 1) === 1;
export const openDaysPerWeek = (days: OpenDays) => DAY_NAMES.filter((_, weekday) => isOpen(days, weekday)).length;

export type Calendar = {
  /** Open days between the start of the replay's first week and `time`. */
  openTime: (time: number) => number;
  /** The earliest moment by which `open` open days have passed. */
  closingTime: (open: number) => number;
  /** `time` itself when open, otherwise the next opening. */
  nextOpen: (time: number) => number;
};

/** `firstWeekday` is the weekday of day 0: 0 for Monday. */
export function calendar(days: OpenDays, firstWeekday: number): Calendar {
  if (days === EVERY_DAY) return { openTime: (time) => time, closingTime: (open) => open, nextOpen: (time) => time };
  const perWeek = openDaysPerWeek(days);
  if (perWeek === 0) throw new Error("A step has to be open at least one day a week.");
  const before = [0];
  const open: number[] = [];
  for (let weekday = 0; weekday < 7; weekday += 1) {
    before.push(before[weekday] + (isOpen(days, weekday) ? 1 : 0));
    if (isOpen(days, weekday)) open.push(weekday);
  }
  return {
    openTime(time) {
      const shifted = time + firstWeekday;
      const day = Math.floor(shifted);
      const weekday = ((day % 7) + 7) % 7;
      return Math.floor(day / 7) * perWeek + before[weekday] + (isOpen(days, weekday) ? shifted - day : 0);
    },
    closingTime(amount) {
      // A whole number of open days is reached at the end of a day, not at the next opening.
      const whole = Math.ceil(amount) - 1;
      const index = ((whole % perWeek) + perWeek) % perWeek;
      return Math.floor(whole / perWeek) * 7 + open[index] + (amount - whole) - firstWeekday;
    },
    nextOpen(time) {
      const shifted = time + firstWeekday;
      const day = Math.floor(shifted);
      const weekday = ((day % 7) + 7) % 7;
      for (let ahead = 0; ahead < 8; ahead += 1) {
        if (isOpen(days, (weekday + ahead) % 7)) return ahead === 0 ? time : day + ahead - firstWeekday;
      }
      return time;
    },
  };
}
