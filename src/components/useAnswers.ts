"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { type Answers } from "@/engine/answers.ts";
import type { Progress, Understood } from "@/engine/understand.ts";
import type { Ask, Reply } from "@/engine/worker.ts";

type Unnumbered<T> = T extends unknown ? Omit<T, "id"> : never;

/** The worker behind the page. Starts from the answers the page was built with. */
export function useAnswers(initial: Answers, onUnderstood: (result: Understood | { error: string }) => void) {
  const worker = useRef<Worker | null>(null);
  const latest = useRef({ line: 0, glance: 0, curve: 0, forecast: 0, dates: 0 });
  const next = useRef(1);
  const [answers, setAnswers] = useState(initial);
  const [progress, setProgress] = useState<Progress | null>(null);
  const understood = useRef(onUnderstood);
  useEffect(() => {
    understood.current = onUnderstood;
  });
  const [working, setWorking] = useState(false);

  useEffect(() => () => worker.current?.terminate(), []);

  const ask = useCallback((question: Unnumbered<Ask>) => {
    if (!worker.current) {
      worker.current = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
      worker.current.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
        if (data.id !== latest.current[data.kind]) return;
        if (data.finished) {
          if (data.kind === "line") setWorking(false);
          return;
        }
        const { progress: reached, understood: result, ...part } = data.part;
        if (reached) setProgress(reached);
        else if (result) {
          setProgress(null);
          understood.current(result);
        } else setAnswers((value) => ({ ...value, ...part }));
      });
    }
    const id = next.current++;
    latest.current[question.kind] = id;
    // A dragged line and a settled one are the same question, so either replaces the other.
    for (const other of ["line", "glance", "dates"] as const) if (["line", "glance", "dates"].includes(question.kind) && other !== question.kind) latest.current[other] = 0;
    if (question.kind === "line") setWorking(true);
    if (question.kind === "line" || question.kind === "glance") setProgress(null);
    worker.current.postMessage({ ...question, id } as Ask);
  }, []);

  const reset = useCallback((value: Answers) => {
    latest.current = { line: 0, glance: 0, curve: 0, forecast: 0, dates: 0 };
    setProgress(null);
    setWorking(false);
    setAnswers(value);
  }, []);

  return { answers, working, progress, ask, reset };
}
