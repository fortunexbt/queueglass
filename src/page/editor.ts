import { FILE_LIMIT, parseArrivals } from "../engine/arrivals.ts";
import { DAY_NAMES, WEEKDAYS, isOpen } from "../engine/calendar.ts";
import { type Line, type Step, type Unit, AWAY_RANGE, CAPACITY_RANGE, HANDS_RANGE, NAME_LENGTH, STEP_COUNT, normalizeLine } from "../engine/line.ts";
import { type Dated } from "../engine/record.ts";
import { periodDays } from "../engine/simulate.ts";
import { dateOf, moment, plural } from "../engine/words.ts";
import { type Attributes, arrange, button, el, rows, say, set } from "./dom.ts";

type Text = "name" | "capacity" | "hands" | "visits" | "away";
type Row = Record<Text, string> & { open: number; rest: Pick<Step, "variation" | "awaySpread"> };
const rowOf = (step: Step): Row => ({ name: step.name, capacity: String(step.capacity), hands: String(step.hands), visits: String(Math.round(step.visits * 100)), away: String(step.away), open: step.open, rest: { variation: step.variation, awaySpread: step.awaySpread || 0.6 } });
const stepOf = (row: Row) => ({ ...row.rest, name: row.name, away: row.away || 0, capacity: row.capacity, hands: row.hands || 1, visits: row.visits === "" ? 1 : Number(row.visits) / 100, open: row.open });
const arrivalsText = (line: Line) => line.arrivals.map((count, index) => (line.start ? `${dateOf(line, index * periodDays(line))},${count}` : count)).join("\n");
const VARIATIONS = [
  [0, "All the same size"],
  [0.5, "Fairly alike"],
  [1, "Mixed"],
  [1.5, "Wildly different"],
] as const;

type Does = {
  change: (line: Line) => void;
  /** Different work altogether, not a change to this line. */
  replace: (line: Line) => void;
  dates: (dated: Dated) => void;
  example: () => void;
};

/** Made again when the line is replaced from outside, so its drafts never go stale. */
export function editor(first: Line, does: Does) {
  let line = first;
  let steps = first.steps.map(rowOf);

  const edit = (next: Row[], unit = line.unit) => {
    steps = next;
    showSteps();
    const changed = normalizeLine({ ...line, unit, steps: next.map(stepOf) });
    // A line with a step more or less is another line, and what was inferred no longer fits it.
    if (changed) (changed.steps.length === line.steps.length ? does.change : does.replace)(changed);
  };
  const editRow = (index: number, change: Partial<Row>) => edit(steps.map((row, at) => (at === index ? { ...row, ...change } : row)));
  const tell = (text: string, bad = false) => {
    set(status, { "data-bad": bad });
    say(status, text);
  };
  const load = (source: string, unit: Unit) => {
    const parsed = parseArrivals(source, unit);
    if ("error" in parsed) {
      tell(parsed.error, true);
      return false;
    }
    const total = parsed.arrivals.reduce((sum, count) => sum + count, 0);
    const skipped = parsed.skipped ? ` Skipped ${plural(parsed.skipped, "row")} with no count or date.` : "";
    if (parsed.dated) {
      tell(`Found ${parsed.dated.names.join(", ")} on ${plural(parsed.dated.rows.length, "item")}.${skipped}`);
      does.dates(parsed.dated);
      return true;
    }
    const next = normalizeLine({ ...line, arrivals: parsed.arrivals, start: parsed.start, unit });
    if (next) does.replace(next);
    tell(`Loaded ${plural(total, "item")} over ${plural(parsed.arrivals.length, unit)}${parsed.start ? `, from ${moment(parsed, 0)}` : ""}.${skipped}`);
    return true;
  };
  const read = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > FILE_LIMIT) return tell("That file is over 20 MB. Export only the date columns.", true);
    const source = await chosen.text();
    if (load(source, line.unit)) text.value = source.length > 200_000 ? "" : source;
  };

  const list = el("ol");
  const stepRows = rows((_: Row, index) => {
    const field = (key: Text, label: string, attributes: Attributes) => {
      const [name, input] = [el("span", {}, label), el("input", attributes)];
      input.addEventListener("input", () => editRow(index, { [key]: input.value }));
      return { key, name, input, node: el("label", { class: key === "name" && "wide" }, name, input) };
    };
    const count = { type: "number", inputmode: "numeric" };
    const amount = { type: "number", inputmode: "decimal", step: "any" };
    const fields = [
      field("name", "Name", { id: `step-name-${index}`, maxlength: NAME_LENGTH, autocomplete: "off" }),
      field("capacity", "", { id: `step-capacity-${index}`, ...amount, min: CAPACITY_RANGE[0], max: CAPACITY_RANGE[1] }),
      field("hands", "Worked on at once", { ...count, min: HANDS_RANGE[0], max: HANDS_RANGE[1] }),
      field("visits", "% that need it", { ...count, min: 1, max: 100 }),
      field("away", "Days out of your hands", { ...amount, min: AWAY_RANGE[0], max: AWAY_RANGE[1] }),
    ];
    const week = DAY_NAMES.map((weekday, day) => button({ "aria-label": weekday }, () => editRow(index, { open: steps[index].open ^ (1 << day) || steps[index].open }), weekday[0]));
    const days = el("div", { class: "week", role: "group" }, ...week);
    const remove = button({ class: "plain" }, () => edit(steps.filter((_, at) => at !== index)), "Remove");
    return { node: el("li", {}, ...fields.map(({ node }) => node), days, remove), fields, week, days, remove };
  });
  const showSteps = () => {
    const shown = stepRows(steps, (row, step, index) => {
      const called = step.name || `step ${index + 1}`;
      for (const { key, input } of row.fields) if (input.value !== step[key]) input.value = step[key];
      say(row.fields[1].name, `Finishes a ${line.unit}`);
      set(row.fields[1].input, { "aria-invalid": !(Number(step.capacity) > 0) && "true" });
      set(row.days, { "aria-label": `Days ${called} runs` });
      for (const [day, node] of row.week.entries()) set(node, { "aria-pressed": String(isOpen(step.open, day)) });
      set(row.remove, { "aria-label": `Remove ${called}`, disabled: steps.length <= STEP_COUNT[0] });
    });
    arrange(list, shown);
    set(add, { disabled: steps.length >= STEP_COUNT[1] });
  };
  const add = button({ class: "solid" }, () => edit([...steps, { name: `Step ${steps.length + 1}`, capacity: steps.at(-1)?.capacity ?? "1", hands: "1", visits: "100", away: "0", open: WEEKDAYS, rest: { variation: 1, awaySpread: 0.6 } }]), "Add a step");
  const variations = VARIATIONS.map(([value, name]) => ({ value, node: button({}, () => edit(steps.map((row) => ({ ...row, rest: { ...row.rest, variation: value } }))), name) }));

  const text = el("textarea", { id: "arrivals", rows: 9, spellcheck: "false", "aria-describedby": "arrivals-help" });
  text.value = arrivalsText(first);
  const file = el("input", { type: "file", accept: ".csv,.tsv,.txt,.json", hidden: true });
  file.addEventListener("change", () => void read(file.files?.[0]));
  const units = (["day", "week"] as const).map((unit) => ({ unit, node: button({}, () => load(text.value, unit) || edit(steps, unit), `Count per ${unit}`) }));
  const actions = el("div", { class: "actions" });
  const always = [button({ class: "solid" }, () => load(text.value, line.unit), "Work it out"), button({ class: "plain" }, () => file.click(), "Choose a file"), file];
  const back = button({ class: "plain" }, does.example, "Back to the example");
  const status = el("p", { class: "status", role: "status" });

  const intake = el("div", { class: "intake" },
    el("h3", {}, el("label", { for: "arrivals" }, "Your dates")),
    el("p", { id: "arrivals-help" },
      "Drop an export from Jira, Linear or GitHub here. A created and a closed date on each item is enough to work the line out, and every date in between adds a step. Without closing dates, paste counts like ",
      el("code", {}, "2026-03-02,14"),
      " and describe the steps yourself. Nothing leaves this tab.",
    ),
    text,
    actions,
    el("div", { class: "choices", role: "group", "aria-label": "Count arrivals and capacity per day or week" }, ...units.map(({ node }) => node)),
    status,
  );
  intake.addEventListener("dragover", (event) => {
    event.preventDefault();
    set(intake, { "data-over": true });
  });
  intake.addEventListener("dragleave", () => set(intake, { "data-over": false }));
  intake.addEventListener("drop", (event) => {
    event.preventDefault();
    set(intake, { "data-over": false });
    void read(event.dataTransfer?.files[0]);
  });

  return {
    node: el("div", { class: "editor" },
      el("div", { class: "steps" },
        el("h3", {}, "Steps, in order"),
        list,
        add,
        el("fieldset", { class: "choices" }, el("legend", {}, "How different are the jobs in size?"), ...variations.map(({ node }) => node)),
      ),
      intake,
    ),
    update(next: Line, isExample: boolean) {
      line = next;
      showSteps();
      for (const { value, node } of variations) set(node, { "aria-pressed": String(line.steps.every((step) => Math.abs(step.variation - value) < 0.13)) });
      for (const { unit, node } of units) set(node, { "aria-pressed": String(line.unit === unit) });
      arrange(actions, [...always, !isExample && back]);
    },
  };
}
