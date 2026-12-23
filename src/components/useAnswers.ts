"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { type Answers } from "@/engine/answers.ts";
import { type Line } from "@/engine/line.ts";
import type { Ask, Reply } from "@/engine/worker.ts";

type Unnumbered<T> = T extends unknown ? Omit<T, "id"> : never;

/** The worker behind the page. Starts from the answers the page was built with. */
export function useAnswers(initial: Answers) {
  const worker = useRef<Worker | null>(null);
  const latest = useRef({ line: 0, glance: 0, curve: 0, forecast: 0 });
  const next = useRef(1);
  const [answers, setAnswers] = useState<{ value: Answers; of: Line | null }>({ value: initial, of: null });
  const [working, setWorking] = useState(false);

  useEffect(() => () => worker.current?.terminate(), []);

  const ask = useCallback((question: Unnumbered<Ask>) => {
    if (!worker.current) {
      worker.current = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
      worker.current.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
        if (data.id !== latest.current[data.kind]) return;
        if (data.finished) {
          if (data.kind === "line") setWorking(false);
        } else setAnswers(({ value, of }) => ({ value: { ...value, ...data.part }, of }));
      });
    }
    const id = next.current++;
    latest.current[question.kind] = id;
    // A dragged line and a settled one are the same question, so either replaces the other.
    if (question.kind === "line") latest.current.glance = 0;
    if (question.kind === "glance") latest.current.line = 0;
    if (question.kind === "line") setWorking(true);
    worker.current.postMessage({ ...question, id } as Ask);
  }, []);

  const reset = useCallback((value: Answers) => {
    latest.current = { line: 0, glance: 0, curve: 0, forecast: 0 };
    setWorking(false);
    setAnswers({ value, of: null });
  }, []);

  return { answers: answers.value, working, ask, reset };
}
