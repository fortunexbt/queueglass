import { type Answers, busiestDay } from "../engine/answers.ts";
import { type Belief, possible } from "../engine/belief.ts";
import { type Line } from "../engine/line.ts";
import { type Dated } from "../engine/record.ts";
import { decodeBelief, decodeLine, encodeLine } from "../engine/share.ts";
import { periodDays, simulate } from "../engine/simulate.ts";
import { type Change, applyChange, reopen, worthOf } from "../engine/study.ts";
import { type Report, type Understood } from "../engine/understand.ts";
import { days, moment, number, verdict } from "../engine/words.ts";
import { buildFlow, dailyCounts } from "../glass/flow.ts";
import { Asking } from "./answers.ts";
import { backwards } from "./backwards.ts";
import { loadCurve } from "./curve.ts";
import { type Child, arrange, button, el, remember, say, set, soon, svg } from "./dom.ts";
import { editor } from "./editor.ts";
import { forecastRack } from "./forecast.ts";
import { leverList, vial } from "./levers.ts";
import { limitTrade } from "./limits.ts";
import { type Clock, stage } from "./stage.ts";
import { timeline } from "./timeline.ts";

/** A line, the doubts about it when it was inferred, and how it was tested. */
export type Case = { line: Line; belief: Belief | null; report: Report | null };
/** What the build worked out about the example, printed into the page. */
export type Built = { example: Case; about: string; answers: Answers };

/** A run of the line for the glass and the timeline: seed 1, the same one the build used. */
function watch(line: Line, belief: Belief | null) {
  const flow = buildFlow(line, simulate(possible(line, belief, 1), 1));
  const span = Math.max(1, Math.ceil(flow.end));
  const counts = dailyCounts(flow, span);
  return { counts, span, busiest: busiestDay(counts.total) };
}
/** Late on the busiest day, when the most is waiting. */
const opening = (busiest: number) => busiest + 0.93;
const bare = () => window.location.href.replace(/#.*$/, "");

/** `words` is the part under the page that never changes: how it works and how it was tested. */
export function queueglass({ example, about, answers: built }: Built, words: Element) {
  // What the page compares against: the line as it was loaded or last imported.
  let loaded = example;
  let line = example.line;
  let before = built.study;
  let measured = built.study;
  let trouble = "";
  let day = watch(example.line, example.belief).busiest;
  let batch = 1;
  let copied = "";
  let phone = false;
  let still = false;
  let untouched = true;
  const clock: Clock = { time: opening(day), playing: false, pace: 1 };
  const seeing = remember<ReturnType<typeof watch>>();
  const seen = () => seeing([line, loaded.belief], () => watch(line, loaded.belief));
  const fullest = remember<number[]>();
  const peaks = () => fullest([loaded], () => watch(loaded.line, loaded.belief).counts.here.map((counts) => counts.reduce((most, count) => Math.max(most, count), 0)));

  const refresh = soon(() => {
    show();
    askForecast();
  });
  const play = (on: boolean) => {
    clock.playing = on;
    refresh();
  };
  const seek = (time: number) => {
    clock.time = time;
    document.querySelector(".stage canvas")?.dispatchEvent(new CustomEvent("seek", { detail: time }));
    day = Math.floor(time);
    refresh();
  };

  // Every line on screen ends up in the address, after the #. Safari allows only a few
  // address changes a second, so dragging waits until it settles.
  let settle = 0;
  const adopt = (next: Line, settled = true) => {
    const { line: original, belief } = loaded;
    untouched = false;
    line = next;
    if (settled) asking.ask({ kind: "line", line: next, belief, curveStep: null });
    else asking.ask({ kind: "glance", line: next, original, belief });
    window.clearTimeout(settle);
    settle = window.setTimeout(() => window.history.replaceState(null, "", next === example.line ? bare() : `${bare()}#${encodeLine(next, belief)}`), 250);
    refresh();
  };
  /** A different line altogether, not a change to this one. */
  const load = (next: Case) => {
    loaded = next;
    batch = 1;
    trouble = "";
    seek(opening(watch(next.line, next.belief).busiest));
    if (next === example) {
      asking.reset(built);
      before = built.study;
      window.clearTimeout(settle);
      line = example.line;
      window.history.replaceState(null, "", bare());
    } else adopt(next.line);
    edit = newEditor();
  };
  const landed = (result: Understood | { error: string }) => {
    if ("error" in result) trouble = result.error;
    else {
      load(result);
      if (!still) play(true);
    }
  };
  const asking = new Asking(built, refresh, landed);
  /** Dates in, a line out. The glass keeps showing the last line until the new one is ready. */
  const workBackwards = (dated: Dated) => {
    trouble = "";
    asking.ask({ kind: "dates", dated });
    glass.scrollIntoView({ behavior: still ? "auto" : "smooth" });
  };
  /** A shared link, on arrival or pasted over the current one. */
  const open = () => {
    const shared = decodeLine(window.location.hash);
    if (shared) load({ line: shared, belief: decodeBelief(window.location.hash, shared), report: null });
  };

  const setCapacity = (step: number, capacity: number, settled: boolean) =>
    adopt({ ...line, steps: line.steps.map((other, index) => (index === step ? { ...other, capacity } : other)) }, settled);
  const toggleDay = (step: number, weekday: number) => {
    const days = line.steps[step].open ^ (1 << weekday);
    if (days) adopt({ ...line, steps: line.steps.map((other, index) => (index === step ? { ...other, open: days } : other)) });
  };
  const tryChange = (change: Change) => {
    adopt(change.kind === "days" ? reopen(line, change.step, change.open) : applyChange(line, change));
    glass.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
    if (!still) play(true);
  };
  const undo = () => {
    if (loaded === example) load(example);
    else {
      adopt(loaded.line);
      edit = newEditor();
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${bare()}#${encodeLine(line, loaded.belief)}`);
      copied = "Link copied";
    } catch {
      copied = "Copy it from the address bar";
    }
    refresh();
    window.setTimeout(() => {
      copied = "";
      refresh();
    }, 2600);
  };

  // The chance of being done is asked for once the day under the playhead has settled.
  let asked: unknown[] = [];
  let wait = 0;
  const askForecast = () => {
    const about = [line, loaded.belief, day, batch];
    if (about.every((value, index) => value === asked[index])) return;
    asked = about;
    window.clearTimeout(wait);
    wait = window.setTimeout(() => {
      const period = Math.min(line.arrivals.length - 1, Math.floor(day / periodDays(line)));
      if (untouched && period === built.forecast.period && batch === 1) return;
      asking.ask({ kind: "forecast", line, belief: loaded.belief, period, batch });
    }, 240);
  };

  // The top of the page
  const copier = el("span", { role: "status" });
  const header = el("header", { class: "top" },
    el("p", { class: "brand" }, "queueglass"),
    el("nav", {}, el("a", { href: "#your-line" }, "Use your own dates"), button({ class: "plain" }, () => void copy(), copier)),
  );
  const title = el("h1", { id: "verdict" });
  const detail = el("p");
  let advice: Change | undefined;
  const follow = button({ class: "turn" }, () => tryChange(advice!));
  const said = el("div", { class: "said" });
  const step = el("p");
  const share = el("progress", { max: 1, "aria-label": "Working backwards" });
  const progressing = el("div", { class: "said" }, step, share);
  const wrong = el("p", { class: "said trouble" });
  const difference = el("p");
  const change = el("div", { class: "said" }, difference, button({ class: "turn" }, undo, "Put it back"));
  const then = el("div", { class: "then", "aria-live": "polite" });

  // The glass and its player
  const vessels = stage(clock, {
    day: (at) => {
      day = at;
      refresh();
    },
    end: () => play(false),
    capacity: setCapacity,
    openDays: toggleDay,
  });
  const icon = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  const player = button({ class: "play" }, () => {
    if (!clock.playing && clock.time >= seen().span - 0.01) seek(0);
    play(!clock.playing);
  }, icon);
  const date = el("time");
  const amount = document.createTextNode("");
  const pace = button({ class: "plain" }, () => {
    clock.pace = clock.pace === 1 ? 7 : 1;
    refresh();
  });
  const tube = timeline((at) => seek(at + 0.5));
  const inLine = el("p", {}, amount, pace);
  const glass = el("section", { id: "glass", class: "opening", "aria-labelledby": "verdict" },
    el("div", { class: "verdict" }, title, then),
    vessels.node,
    el("div", { class: "player" }, player, el("div", { class: "now" }, date, inLine), tube.node),
  );

  // Under the glass
  const lead = (id: string, name: string, ...children: Child[]) => el("div", { class: "lead" }, el("h2", { id }, name), ...children);
  const gaveAway = remember<Element | null>();
  const dates = ({ line: original, belief, report }: Case) =>
    belief &&
    el("section", { id: "dates", class: "part whole", "aria-labelledby": "dates-title" },
      lead("dates-title", "What the dates gave away",
        el("p", {}, `Nobody told me how this line works. I had the dates each item moved and tried ${report ? `${number(report.sims)} lines` : "hundreds of lines"} until I had 40 that would leave the same dates behind. Each tick is one of those. Where they bunch up, the dates settle it. Where they spread out, they can’t.`),
      ),
      backwards(original, belief, report),
    );

  const [rerun, worth, caption] = [el("p"), el("p"), el("figcaption")];
  const beads = vial();
  const levers = leverList(tryChange);
  const leverBox = el("div", {}, levers.node);
  const curveLoads = el("p");
  const curve = loadCurve((step) => asking.ask({ kind: "curve", line, belief: loaded.belief, step }), setCapacity);
  const runs = el("p");
  const forecast = forecastRack((next) => {
    batch = next;
    refresh();
  });
  const limits = limitTrade((wipLimit) => adopt({ ...line, wipLimit }));
  const newEditor = () => editor(line, { change: adopt, replace: (next) => load({ line: next, belief: null, report: null }), dates: workBackwards, example: () => load(example) });
  let edit = newEditor();
  const parts = {
    levers: el("section", { class: "part", "aria-labelledby": "levers-title" }, lead("levers-title", "One change at a time", rerun, worth, el("figure", {}, beads.node, caption)), leverBox),
    curve: el("section", { class: "part flip", "aria-labelledby": "curve-title" }, lead("curve-title", "How full is too full", curveLoads, el("p", {}, "Drag the blue bead to change the step’s capacity.")), curve.node),
    forecast: el("section", { class: "part", "aria-labelledby": "forecast-title" }, lead("forecast-title", "When will it be done?", runs), forecast.node),
    limits: el("section", { class: "part flip", "aria-labelledby": "limit-title" },
      lead("limit-title", "What a WIP limit buys",
        el("p", {}, "Suppose there is always more work at the door, and each step after the first may hold only so many items. A tight limit starves the slow step. A loose one lets work pile up inside."),
        el("p", {}, "A limit doesn’t finish the pile sooner. It keeps it at the front, where you can still change its order. Tap a tube to set it."),
      ),
      limits.node,
    ),
    yours: el("section", { id: "your-line", class: "part whole", "aria-labelledby": "line-title" }),
  };
  const yourLine = el("h2", { id: "line-title" }, "Your line");
  const main = el("main");
  const status = el("p", { class: "sr-only", role: "status" });

  function show() {
    const { answers, progress, working } = asking;
    const { line: original, belief, report } = loaded;
    if (answers.study !== measured) {
      measured = answers.study;
      if (line === original) before = measured;
    }
    // Right after a step is taken out, the answers still know about it.
    const stays = (step: number) => step < line.steps.length;
    const study = { ...answers.study, steps: answers.study.steps.filter((_, step) => stays(step)) };
    const pulled = answers.levers.filter(({ change }) => !("step" in change) || stays(change.step));
    const isExample = loaded === example;
    const changed = line !== original;
    const patience = Math.max(0.5, before.spread.p95);
    const { p50, p85, dots } = study.spread;
    const answered = verdict(line, study, pulled, report?.backtests, belief !== null);
    const { counts, span } = seen();
    const today = Math.min(day, span - 1);
    const usual = (answers.against ?? before).spread.p85;
    const faster = usual - p85;

    say(copier, copied || "Copy a link to this line");
    say(title, progress ? "Working backwards from your dates." : answered.title);
    say(detail, `${isExample ? `${about} ` : ""}${answered.detail}`);
    advice = answered.lever?.change;
    say(follow, advice?.kind === "days" ? "Turn that tap" : "Try that change");
    set(said, { "data-off": Boolean(progress || trouble || changed) });
    arrange(said, [detail, advice && follow]);
    if (progress) {
      say(step, progress.checking ? "Hiding the last part of the record and checking the line against it." : `Trying out lines until some behave like yours. Step ${progress.step + 1} of ${progress.steps}.`);
      share.value = progress.share;
    }
    say(wrong, trouble);
    // Until the first rerun lands, the numbers still belong to the line before the change.
    if (measured === before) say(difference, "Rerunning the line with your change.");
    else {
      const verdict = Math.abs(faster) < 0.05 || days(p85) === days(usual) ? "That is no real difference." : faster > 0 ? `That is ${days(faster)} sooner.` : `That is ${days(-faster)} later.`;
      say(difference, "With your change, slow items take ", el("b", {}, days(p85)), " instead of ", el("b", {}, days(usual)), `. ${verdict}`);
    }
    arrange(then, [said, progress ? progressing : trouble ? wrong : changed && change]);

    vessels.update({ line, belief, original, orientation: phone ? "down" : "across", patience, peaks: peaks(), counts, day: today, end: span, still, poster: isExample && !changed });
    set(player, { "aria-label": clock.playing ? "Pause" : "Play" });
    say(icon, clock.playing ? svg("path", { d: "M8 5v14M16 5v14" }) : svg("path", { class: "solid-icon", d: "M7 4.5v15l12-7.5Z" }));
    say(date, moment(line, today));
    amount.data = `${number(counts.total[today])} in the line`;
    say(pace, clock.pace === 1 ? "Speed up" : "Slow down");
    tube.update(line, counts.total, today);

    say(rerun, `${belief ? "Every change is tried on all 40 lines that fit your dates." : "Every change is tried on 40 runs of the line."} Each rerun has the same jobs in the same order, so what you see is the change and not luck.`);
    say(worth, `A dark bead is a line where the slowest 15 in 100 finish at least ${days(worthOf(p85))} sooner.`);
    beads.update(dots, patience, `Half are through in ${days(p50)}, 85 in 100 in ${days(p85)}`);
    say(caption, `These are 100 items as the line runs today, quickest on the left and darker the longer they took. Half are out in ${days(p50)}. The slowest 15 start at the mark, ${days(p85)}.`);
    set(leverBox, { "data-busy": working });
    levers.update(line, study, pulled, advice);
    say(curveLoads, `A step that is always busy has no slack to absorb a bad day, so waiting climbs slowly and then all at once. This is that curve for your step, run at ${answers.curve.points.length} loads with your arrivals.`);
    curve.update(line, study, answers.curve, patience);
    say(runs, `160 runs from the day under the playhead, each with different luck${belief ? " and a different one of the lines that fit" : ""}. A tube fills as more of them finish.`);
    forecast.update(line, Math.floor(answers.forecast.period * periodDays(line)), batch, answers.forecast.result, answers.forecast.batch !== batch);
    const several = line.steps.length > 1;
    if (several) limits.update(answers.limits, line.wipLimit, patience);
    edit.update(line, isExample && !changed);
    arrange(parts.yours, [yourLine, edit.node]);
    arrange(main, [gaveAway([loaded], () => dates(loaded)), parts.levers, parts.curve, parts.forecast, several && parts.limits, parts.yours, words]);
    say(status, changed && !working ? `Slow items now take ${days(p85)}.` : "");
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || !(event.target instanceof Element)) return;
    if (event.target.closest("input, textarea, select, button, a, [role=slider]")) return;
    if (event.code === "Space") {
      event.preventDefault();
      play(!clock.playing);
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      seek(Math.max(0, Math.floor(clock.time) + (event.key === "ArrowRight" ? 1 : -1)) + 0.5);
    }
  };

  return {
    nodes: [header, glass, main, status],
    show,
    /** Takes over from the printed page. */
    start() {
      const [narrow, calm] = [window.matchMedia("(max-width: 760px)"), window.matchMedia("(prefers-reduced-motion: reduce)")];
      const look = () => {
        phone = narrow.matches;
        still = calm.matches;
        refresh();
      };
      look();
      open();
      show();
      const focusable = () => [...document.querySelectorAll<HTMLElement>("a, button, input, textarea")];
      const focused = focusable().indexOf(document.activeElement as HTMLElement);
      document.body.replaceChildren(...this.nodes);
      focusable()[focused]?.focus({ preventScroll: true });
      vessels.start();
      for (const list of [narrow, calm]) list.addEventListener("change", look);
      window.addEventListener("hashchange", open);
      window.addEventListener("keydown", onKey);
      askForecast();
      // The run starts by itself, just before the busiest day turns over.
      if (!still) window.setTimeout(() => play(true), 900);
    },
  };
}
