"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { type Answers, busiestDay } from "@/engine/answers.ts";
import { type Belief, possible } from "@/engine/belief.ts";
import { type Line } from "@/engine/line.ts";
import { type Dated } from "@/engine/record.ts";
import { decodeBelief, decodeLine, encodeLine } from "@/engine/share.ts";
import { periodDays, simulate } from "@/engine/simulate.ts";
import { type Change, applyChange, reopen, worthOf } from "@/engine/study.ts";
import { type Report, type Understood } from "@/engine/understand.ts";
import { days, moment, number, verdict } from "@/engine/words.ts";
import { buildFlow, dailyCounts } from "@/glass/flow.ts";
import Backwards from "./Backwards.tsx";
import Editor from "./Editor.tsx";
import ForecastRack from "./ForecastRack.tsx";
import Levers, { Vial } from "./Levers.tsx";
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

/** A line, the doubts about it when it was inferred, and how it was tested. */
export type Case = { line: Line; belief: Belief | null; report: Report | null };

/** A run of the line for the glass and the timeline: seed 1, the same one the build used. */
function watch(line: Line, belief: Belief | null) {
  const flow = buildFlow(line, simulate(possible(line, belief, 1), 1));
  const span = Math.max(1, Math.ceil(flow.end));
  const counts = dailyCounts(flow, span);
  return { counts, span, busiest: busiestDay(counts.total) };
}
/** Late on the busiest day, when the most is waiting. */
const opening = (busiest: number) => busiest + 0.93;

export default function Queueglass({ example, about, built, children }: { example: Case; about: string; built: Answers; children: ReactNode }) {
  // What the page compares against: the line as it was loaded or last imported.
  const [loaded, setLoaded] = useState(example);
  const [line, setLine] = useState(example.line);
  const { line: original, belief, report } = loaded;
  const [before, setBefore] = useState(built.study);
  const [generation, setGeneration] = useState(0);
  const [trouble, setTrouble] = useState("");
  const landed = useRef<(result: Understood | { error: string }) => void>(() => {});
  const { answers, working, progress, ask, reset } = useAnswers(built, useCallback((result) => landed.current(result), []));
  const { study, levers, curve, limits } = answers;

  const phone = useSyncExternalStore(narrow.subscribe, narrow.now, () => false);
  const still = useSyncExternalStore(calm.subscribe, calm.now, () => false);
  const seen = useMemo(() => watch(line, belief), [line, belief]);
  const first = useMemo(() => watch(original, belief), [original, belief]);
  const peaks = useMemo(() => first.counts.here.map((counts) => counts.reduce((most, count) => Math.max(most, count), 0)), [first]);

  const clock = useRef<Clock>({ time: opening(first.busiest), playing: false, pace: 1 });
  const [day, setDay] = useState(first.busiest);
  const [playing, setPlaying] = useState(false);
  const [pace, setPace] = useState(1);
  const [batch, setBatch] = useState(1);
  const [copied, setCopied] = useState("");
  const changed = line !== original;
  const isExample = loaded === example;
  const patience = Math.max(0.5, before.spread.p95);

  const answered = verdict(line, study, levers, report?.backtests, belief !== null);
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
    (next: Line, settled = true, doubts = belief) => {
      untouched.current = false;
      setLine(next);
      if (settled) ask({ kind: "line", line: next, belief: doubts, curveStep: null });
      else ask({ kind: "glance", line: next, original, belief: doubts });
      window.clearTimeout(settle.current);
      settle.current = window.setTimeout(() => {
        const fragment = encodeLine(next, doubts);
        const url = window.location.href.replace(/#.*$/, "");
        window.history.replaceState(null, "", next === example.line ? url : `${url}#${fragment}`);
      }, 250);
    },
    [ask, belief, example, original],
  );
  /** A different line altogether, not a change to this one. */
  const load = useCallback(
    (next: Case) => {
      setLoaded(next);
      setBatch(1);
      setTrouble("");
      setGeneration((count) => count + 1);
      const start = watch(next.line, next.belief);
      seek(opening(start.busiest));
      if (next === example) {
        reset(built);
        setBefore(built.study);
        window.clearTimeout(settle.current);
        setLine(example.line);
        window.history.replaceState(null, "", window.location.href.replace(/#.*$/, ""));
      } else {
        adopt(next.line, true, next.belief);
      }
    },
    [adopt, built, example, reset, seek],
  );
  useEffect(() => {
    landed.current = (result) => {
      if ("error" in result) setTrouble(result.error);
      else {
        load(result);
        if (!still) play(true);
      }
    };
  }, [load, play, still]);
  /** Dates in, a line out. The glass keeps showing the last line until the new one is ready. */
  const workBackwards = (dated: Dated) => {
    setTrouble("");
    ask({ kind: "dates", dated });
    document.getElementById("glass")?.scrollIntoView({ behavior: still ? "auto" : "smooth" });
  };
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
      load({ line: shared, belief: decodeBelief(window.location.hash, shared), report: null });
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
      if (untouched.current && at === built.forecast.period && batch === 1) return;
      ask({ kind: "forecast", line, belief, period: at, batch });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [ask, batch, belief, built, day, line]);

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
    if (isExample) load(example);
    else {
      adopt(original);
      setGeneration((count) => count + 1);
    }
  };
  const copy = async () => {
    const url = `${window.location.href.replace(/#.*$/, "")}#${encodeLine(line, belief)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied("Link copied");
    } catch {
      setCopied("Copy it from the address bar");
    }
    window.setTimeout(() => setCopied(""), 2600);
  };

  const today = Math.min(day, seen.span - 1);
  const usual = (answers.against ?? before).spread.p85;
  const faster = usual - study.spread.p85;
  // Until the first rerun lands, the numbers still belong to the line before the change.
  const rerunning = study === before;

  return (
    <>
      <header className="top">
        <p className="brand">queueglass</p>
        <nav>
          <a href="#your-line">Use your own dates</a>
          <button type="button" className="plain" onClick={copy}>
            <span role="status">{copied || "Copy a link to this line"}</span>
          </button>
        </nav>
      </header>

      <section id="glass" className="opening" aria-labelledby="verdict">
        <div className="verdict">
          <h1 id="verdict">{progress ? "Working backwards from your dates." : answered.title}</h1>
          <div className="then" aria-live="polite">
            <div className="said" data-off={progress || trouble || changed ? "" : undefined}>
              <p>
                {isExample && `${about} `}
                {answered.detail}
              </p>
              {answered.lever && (
                <button type="button" className="turn" onClick={() => tryChange(answered.lever!.change)}>
                  {answered.lever.change.kind === "days" ? "Turn that tap" : "Try that change"}
                </button>
              )}
            </div>
            {progress ? (
              <div className="said">
                <p>{progress.checking ? "Hiding the last part of the record and checking the line against it." : `Trying out lines until some behave like yours. Step ${progress.step + 1} of ${progress.steps}.`}</p>
                <progress max={1} value={progress.share} aria-label="Working backwards" />
              </div>
            ) : trouble ? (
              <p className="said trouble">{trouble}</p>
            ) : (
              changed && (
                <div className="said">
                  {rerunning ? (
                    <p>Rerunning the line with your change.</p>
                  ) : (
                    <p>
                      With your change, slow items take <b>{days(study.spread.p85)}</b> instead of <b>{days(usual)}</b>.{" "}
                      {Math.abs(faster) < 0.05 || days(study.spread.p85) === days(usual) ? "That is no real difference." : faster > 0 ? `That is ${days(faster)} sooner.` : `That is ${days(-faster)} later.`}
                    </p>
                  )}
                  <button type="button" className="turn" onClick={undo}>
                    Put it back
                  </button>
                </div>
              )
            )}
          </div>
        </div>

        <Stage
          line={line}
          belief={belief}
          original={original}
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
              {number(seen.counts.total[today])} in the line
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
          <Timeline line={line} total={seen.counts.total} day={today} onSeek={(at) => seek(at + 0.5)} />
        </div>
      </section>

      <main>
        {belief && (
          <section id="dates" className="part whole" aria-labelledby="dates-title">
            <div className="lead">
              <h2 id="dates-title">What the dates gave away</h2>
              <p>
                Nobody told me how this line works. I had the dates each item moved and tried {report ? `${number(report.sims)} lines` : "hundreds of lines"} until I had 40 that would leave the same dates behind. Each tick is one of those. Where they bunch up, the dates settle it. Where they spread out, they can&rsquo;t.
              </p>
            </div>
            <Backwards line={original} belief={belief} report={report} />
          </section>
        )}
        <section className="part" aria-labelledby="levers-title">
          <div className="lead">
            <h2 id="levers-title">One change at a time</h2>
            <p>
              {belief ? "Every change is tried on all 40 lines that fit your dates." : "Every change is tried on 40 runs of the line."} Each rerun has the same jobs in the same order, so what you see is the change and not luck.
            </p>
            <p>A dark bead is a line where the slowest 15 in 100 finish at least {days(worthOf(study.spread.p85))} sooner.</p>
            <figure>
              <Vial dots={study.spread.dots} patience={patience} label={`Half are through in ${days(study.spread.p50)}, 85 in 100 in ${days(study.spread.p85)}`} />
              <figcaption>
                These are 100 items as the line runs today, quickest on the left and darker the longer they took. Half are out in {days(study.spread.p50)}. The slowest 15 start at the mark, {days(study.spread.p85)}.
              </figcaption>
            </figure>
          </div>
          <div data-busy={working || undefined}>
            <Levers line={line} study={study} levers={levers} lead={answered.lever?.change} onTry={tryChange} />
          </div>
        </section>

        <section className="part flip" aria-labelledby="curve-title">
          <div className="lead">
            <h2 id="curve-title">How full is too full</h2>
            <p>A step that is always busy has no slack to absorb a bad day, so waiting climbs slowly and then all at once. This is that curve for your step, run at {curve.points.length} loads with your arrivals.</p>
            <p>Drag the blue bead to change the step&rsquo;s capacity.</p>
          </div>
          <LoadCurve line={line} study={study} curve={curve} patience={patience} onStep={(step) => ask({ kind: "curve", line, belief, step })} onCapacity={setCapacity} />
        </section>

        <section className="part" aria-labelledby="forecast-title">
          <div className="lead">
            <h2 id="forecast-title">When will it be done?</h2>
            <p>160 runs from the day under the playhead, each with different luck{belief ? " and a different one of the lines that fit" : ""}. A tube fills as more of them finish.</p>
          </div>
          <ForecastRack line={line} day={Math.floor(answers.forecast.period * periodDays(line))} batch={batch} result={answers.forecast.result} busy={answers.forecast.batch !== batch} onBatch={setBatch} />
        </section>

        {line.steps.length > 1 && <section className="part flip" aria-labelledby="limit-title">
          <div className="lead">
            <h2 id="limit-title">What a WIP limit buys</h2>
            <p>
              Suppose there is always more work at the door, and each step after the first may hold only so many items. A tight limit starves the slow step. A loose one lets work pile up inside.
            </p>
            <p>A limit doesn&rsquo;t finish the pile sooner. It keeps it at the front, where you can still change its order. Tap a tube to set it.</p>
          </div>
          <LimitTrade limits={limits} limit={line.wipLimit} patience={patience} onLimit={(limit) => adopt({ ...line, wipLimit: limit })} />
        </section>}

        <section id="your-line" className="part whole" aria-labelledby="line-title">
          <h2 id="line-title">Your line</h2>
          <Editor
            key={generation}
            line={line}
            isExample={isExample && !changed}
            onChange={adopt}
            onReplace={(next) => load({ line: next, belief: null, report: null })}
            onDates={workBackwards}
            onExample={() => load(example)}
          />
        </section>
        {children}
      </main>
      <p className="sr-only" role="status">
        {changed && !working ? `Slow items now take ${days(study.spread.p85)}.` : ""}
      </p>
    </>
  );
}
