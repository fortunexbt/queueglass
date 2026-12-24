import { type Answers } from "../engine/answers.ts";
import { type Progress, type Understood } from "../engine/understand.ts";
import type { Ask, Reply } from "../engine/worker.ts";

type Unnumbered<T> = T extends unknown ? Omit<T, "id"> : never;
const nothingAsked = () => ({ line: 0, glance: 0, curve: 0, forecast: 0, dates: 0 });

/** The worker behind the page. Starts from the answers the page was built with. */
export class Asking {
  answers: Answers;
  progress: Progress | null = null;
  working = false;
  private worker: Worker | null = null;
  private latest = nothingAsked();
  private next = 1;
  private changed: () => void;
  private understood: (result: Understood | { error: string }) => void;

  constructor(initial: Answers, changed: () => void, understood: (result: Understood | { error: string }) => void) {
    this.answers = initial;
    this.changed = changed;
    this.understood = understood;
  }

  ask(question: Unnumbered<Ask>) {
    if (!this.worker) {
      this.worker = new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
      this.worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => this.hear(data));
    }
    const { kind } = question;
    const id = this.next++;
    this.latest[kind] = id;
    // A dragged line and a settled one are the same question, so either replaces the other.
    const same = ["line", "glance", "dates"] as const;
    if (same.some((other) => other === kind)) for (const other of same) if (other !== kind) this.latest[other] = 0;
    if (kind === "line") this.working = true;
    if (kind === "line" || kind === "glance") this.progress = null;
    this.worker.postMessage({ ...question, id });
    this.changed();
  }

  private hear({ id, kind, part, finished }: Reply) {
    if (id !== this.latest[kind]) return;
    const { progress, understood, ...answers } = part;
    if (finished) {
      if (kind === "line") this.working = false;
    } else if (progress) this.progress = progress;
    else if (understood) {
      this.progress = null;
      this.understood(understood);
    } else this.answers = { ...this.answers, ...answers };
    this.changed();
  }

  reset(answers: Answers) {
    this.latest = nothingAsked();
    this.progress = null;
    this.working = false;
    this.answers = answers;
    this.changed();
  }
}
