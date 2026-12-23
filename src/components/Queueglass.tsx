"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { type Answers, busiestDay } from "@/engine/answers.ts";
import { type Line } from "@/engine/line.ts";
import { decodeLine, encodeLine } from "@/engine/share.ts";
import { periodDays, simulate } from "@/engine/simulate.ts";
import { type Change, applyChange, reopen } from "@/engine/study.ts";
import { changeText, days, moment, number, verdict } from "@/engine/words.ts";
import { buildFlow, dailyCounts } from "@/glass/flow.ts";
import Editor from "./Editor.tsx";
import ForecastRack from "./ForecastRack.tsx";
import Levers from "./Levers.tsx";
import LimitTrade from "./LimitTrade.tsx";
import LoadCurve from "./LoadCurve.tsx";
import Stage, { type Clock } from "./Stage.tsx";
import Timeline from "./Timeline.tsx";
import { useAnswers } from "./useAnswers.ts";

const media = (query: string) => ({
  subscribe: (onChange: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  },
  now: () => window.matchMedia(query).matches,
});
const narrow = media("(max-width: 760px)");
const calm = media("(prefers-reduced-motion: reduce)");

/** A run of the line for the glass and the timeline: seed 1, the same one the build used. */
function watch(line: Line) {
  const flow = buildFlow(line, simulate(line, 1));
  const span = Math.max(1, Math.ceil(flow.end));
  const counts = dailyCounts(flow, span);
  return { counts, span, busiest: busiestDay(counts.at(-1)!) };
}
/** Late on the busiest day, when the most is waiting. */
const opening = (busiest: number) => busiest + 0.93;

export default function Queueglass({ example, built, children }: { example: Line; built: Answers; children: ReactNode }) {
  const [line, setLine] = useState(example);
  // What the page compares against: the line as it was loaded or last imported.
  const [original, setOriginal] = useState(example);
  const [before, setBefore] = useState(built.study);
  const [generation, setGeneration] = useState(0);
  const { answers, working, ask, reset } = useAnswers(built);
  const { study, levers, curve, limits } = answers;

  const phone = useSyncExternalStore(narrow.subscribe, narrow.now, () => false);
  const still = useSyncExternalStore(calm.subscribe, calm.now, () => false);
  const seen = useMemo(() => watch(line), [line]);
  const first = useMemo(() => watch(original), [original]);
  const peaks = useMemo(() => first.counts.slice(0, -1).map((counts) => counts.reduce((most, count) => Math.max(most, count), 0)), [first]);

  const clock = useRef<Clock>({ time: opening(first.busiest), playing: false, pace: 1 });
  const [day, setDay] = useState(first.busiest);
  const [playing, setPlaying] = useState(false);
  const [pace, setPace] = useState(1);
  const [extra, setExtra] = useState(0);
  const [copied, setCopied] = useState("");
  const changed = line !== original;
  const isExample = original === example;
  const slow = Math.max(0.5, before.spread.p95);
  const patience = slow;

  const answered = verdict(line, study, levers);
  const untouched = useRef(true);

  const play = useCallback((on: boolean) => {
    clock.current.playing = on;
    setPlaying(on);
  }, []);
  const seek = useCallback((time: number) => {
    clock.current.time = time;
    document.querySelector(".stage canvas")?.dispatchEvent(new CustomEvent("seek", { detail: time }));
    setDay(Math.floor(time));
  }, []);

  // Every line on screen ends up in the address, after the #. Safari allows only a few
  // address changes a second, so dragging waits until it settles.
  const settle = useRef(0);
  const adopt = useCallback(
    (next: Line, settled = true) => {
      untouched.current = false;
      setLine(next);
      ask({ kind: settled ? "line" : "glance", line: next, curveStep: null });
      window.clearTimeout(settle.current);
      settle.current = window.setTimeout(() => {
        const fragment = encodeLine(next);
        const url = window.location.href.replace(/#.*$/, "");
        window.history.replaceState(null, "", fragment === encodeLine(example) ? url : `${url}#${fragment}`);
      }, 250);
    },
    [ask, example],
  );
  /** A different line altogether, not a change to this one. */
  const load = useCallback(
    (next: Line) => {
      setOriginal(next);
      setExtra(0);
      const start = watch(next);
      seek(opening(start.busiest));
      if (next === example) {
        reset(built);
        setBefore(built.study);
        setLine(example);
        window.history.replaceState(null, "", window.location.href.replace(/#.*$/, ""));
      } else {
        fresh.current = true;
        adopt(next);
      }
    },
    [adopt, built, example, reset, seek],
  );
  const fresh = useRef(false);
  const [measured, setMeasured] = useState(study);
  if (measured !== study) {
    setMeasured(study);
    if (line === original) setBefore(study);
  }

  // A shared link, on arrival or pasted over the current one.
  useEffect(() => {
    const open = () => {
      const shared = decodeLine(window.location.hash);
      if (!shared) return;
      load(shared);
      setGeneration((count) => count + 1);
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [load]);

  // The run starts by itself, just before the busiest day turns over.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => play(true), 900);
    return () => window.clearTimeout(timer);
  }, [play]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const at = Math.min(line.arrivals.length - 1, Math.floor(day / periodDays(line)));
      if (untouched.current && at === built.forecast.period && extra === 0) return;
      ask({ kind: "forecast", line, period: at, extra });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [ask, built, day, extra, line]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || !(event.target instanceof Element)) return;
      if (event.target.closest("input, textarea, select, button, a, [role=slider]")) return;
      if (event.code === "Space") {
        event.preventDefault();
        play(!clock.current.playing);
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        seek(Math.max(0, Math.floor(clock.current.time) + (event.key === "ArrowRight" ? 1 : -1)) + 0.5);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play, seek]);

  const setCapacity = (step: number, capacity: number, settled: boolean) =>
    adopt({ ...line, steps: line.steps.map((other, index) => (index === step ? { ...other, capacity } : other)) }, settled);
  const toggleDay = (step: number, weekday: number) => {
    const open = line.steps[step].open ^ (1 << weekday);
    if (open) adopt({ ...line, steps: line.steps.map((other, index) => (index === step ? { ...other, open } : other)) });
  };
  const tryChange = (change: Change) => {
    adopt(change.kind === "days" ? reopen(line, change.step, change.open) : applyChange(line, change));
    document.getElementById("glass")?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
    if (!still) play(true);
  };
  const undo = () => {
    if (original === example) load(example);
    else adopt(original);
    setGeneration((count) => count + 1);
  };
  const copy = async () => {
    const url = `${window.location.href.replace(/#.*$/, "")}#${encodeLine(line)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied("Link copied");
    } catch {
      setCopied("Copy it from the address bar");
    }
    window.setTimeout(() => setCopied(""), 2600);
  };

  const today = Math.min(day, seen.span - 1);
  const faster = before.spread.p85 - study.spread.p85;

  return (
    <>
      <header className="top">
        <p className="brand">queueglass</p>
        <nav>
          <a href="#your-line">Use your own line</a>
          <button type="button" className="plain" onClick={copy}>
            <span role="status">{copied || "Copy a link to this line"}</span>
          </button>
        </nav>
      </header>

      <section id="glass" className="opening" aria-labelledby="verdict">
        <div className="verdict">
          <h1 id="verdict">{answered.title}</h1>
          <div className="then" aria-live="polite">
            {changed ? (
              <>
                <p>
                  With your change, slow items take <b>{days(study.spread.p85)}</b> instead of <b>{days(before.spread.p85)}</b>.{" "}
                  {Math.abs(faster) < 0.05 ? "That is no real difference." : faster > 0 ? `That is ${days(faster)} sooner.` : `That is ${days(-faster)} later.`}
                </p>
                <button type="button" className="turn" onClick={undo}>
                  Put it back
                </button>
              </>
            ) : (
              <>
                <p>{answered.detail}</p>
                {answered.lever && (
                  <button type="button" className="turn" onClick={() => tryChange(answered.lever!.change)}>
                    {answered.lever.change.kind === "days" ? "Turn that tap" : "Try that change"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <Stage
          line={line}
          original={original}
          study={study}
          orientation={phone ? "down" : "across"}
          clock={clock}
          patience={patience}
          peaks={peaks}
          counts={seen.counts}
          day={today}
          end={seen.span}
          still={still}
          poster={isExample && !changed}
          onDay={setDay}
          onEnd={() => play(false)}
          onCapacity={setCapacity}
          onOpenDays={toggleDay}
        />

        <div className="player">
          <button
            type="button"
            className="play"
            aria-label={playing ? "Pause" : "Play"}
            onClick={() => {
              if (!playing && clock.current.time >= seen.span - 0.01) seek(0);
              play(!playing);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {playing ? <path d="M8 5v14M16 5v14" /> : <path className="solid-icon" d="M7 4.5v15l12-7.5Z" />}
            </svg>
          </button>
          <div className="now">
            <time>{moment(line, today)}</time>
            <p>
              {number(seen.counts.at(-1)![today])} in the line
              <button
                type="button"
                className="plain"
                onClick={() => {
                  const next = pace === 1 ? 7 : 1;
                  clock.current.pace = next;
                  setPace(next);
                }}
              >
                {pace === 1 ? "Speed up" : "Slow down"}
              </button>
            </p>
          </div>
          <Timeline line={line} total={seen.counts.at(-1)!} day={today} onSeek={(at) => seek(at + 0.5)} />
        </div>
      </section>

      <main>
        <section className="part" aria-labelledby="levers-title">
          <div className="lead">
            <h2 id="levers-title">One change at a time</h2>
            <p>
              Each row reruns the whole {line.arrivals.length > 1 ? "record" : "line"} with one thing different, on the same jobs in the same order, so what you see is the change and not luck.
            </p>
            <p>
              A vial holds 100 beads, one for each item in a hundred, quickest on the left. Darker beads waited longer. The mark is where the slowest 15 begin.
            </p>
          </div>
          <div data-busy={working || undefined}>
            <Levers line={line} study={study} levers={levers} patience={patience} onTry={tryChange} />
          </div>
        </section>

        <section className="part flip" aria-labelledby="curve-title">
          <div className="lead">
            <h2 id="curve-title">How full is too full</h2>
            <p>A step that is always busy has no slack to absorb a bad day, so waiting climbs slowly and then all at once. This is that curve for your step, run at 13 loads with your arrivals.</p>
            <p>Drag the blue bead to change the step&rsquo;s capacity.</p>
          </div>
          <LoadCurve line={line} study={study} curve={curve} patience={patience} onStep={(step) => ask({ kind: "curve", line, step })} onCapacity={setCapacity} />
        </section>

        <section className="part" aria-labelledby="forecast-title">
          <div className="lead">
            <h2 id="forecast-title">When will it be done?</h2>
            <p>160 runs of the line up to this day, each with different luck. A tube fills as more of them finish.</p>
          </div>
          <ForecastRack line={line} day={Math.floor(answers.forecast.period * periodDays(line))} waiting={seen.counts.at(-1)![Math.min(seen.span - 1, (answers.forecast.period + 1) * periodDays(line) - 1)] ?? 0} extra={extra} result={answers.forecast.result} busy={answers.forecast.extra !== extra} onExtra={setExtra} />
        </section>

        <section className="part flip" aria-labelledby="limit-title">
          <div className="lead">
            <h2 id="limit-title">What a WIP limit buys</h2>
            <p>
              Suppose there is always more work at the door, and each step after the first may hold only so many items. A tight limit starves the slow step. A loose one lets work pile up inside.
            </p>
            <p>A limit doesn&rsquo;t finish the pile sooner. It keeps it at the front, where you can still change its order. Tap a tube to set it.</p>
          </div>
          <LimitTrade limits={limits} limit={line.wipLimit} patience={patience} onLimit={(limit) => adopt({ ...line, wipLimit: limit })} />
        </section>

        <section id="your-line" className="part whole" aria-labelledby="line-title">
          <h2 id="line-title">Your line</h2>
          <Editor
            key={generation}
            line={line}
            modelSlow={study.spread.p85}
            isExample={isExample && !changed}
            onChange={(next, replaced) => (replaced ? load(next) : adopt(next))}
            onExample={() => {
              load(example);
              setGeneration((count) => count + 1);
            }}
          />
        </section>
        {children}
      </main>
      <p className="sr-only" role="status">
        {changed && !working ? `${changeText(line, levers[0].change) && answered.title} Slow items take ${days(study.spread.p85)}.` : ""}
      </p>
    </>
  );
}
