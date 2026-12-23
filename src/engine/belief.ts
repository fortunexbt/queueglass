// A line with its doubts attached. When the steps were inferred from dates, every question is
// asked of many lines that could each have produced the record, so an answer carries the
// uncertainty of the inference as well as the luck of the draw.
import { type Line, type Step } from "./line.ts";
import { type Traits } from "./infer.ts";

export type Belief = {
  /** Per step: the possible steps, and the values the line showed when they were inferred. */
  steps: ({ draws: Traits[]; base: Traits } | null)[];
};

/** With this many hands or more, extra capacity is extra hands. Below it, a small team goes faster. */
const TEAM = 5;

/**
 * More capacity, as someone would really add it. Each job still takes a hand as long as it
 * did, which matters: from dates alone many busy hands and time spent away look the same, and
 * a model that sped jobs up would promise savings that hiring can't deliver.
 */
export function scaleCapacity(step: Step, ratio: number): Step {
  if (step.hands < TEAM) return { ...step, capacity: step.capacity * ratio };
  const hands = Math.max(1, Math.round(step.hands * ratio));
  return { ...step, hands, capacity: (step.capacity * hands) / step.hands };
}

/** The line as run number `seed` sees it: one possible truth, with the visitor's changes applied to it. */
export function possible(line: Line, belief: Belief | null, seed: number): Line {
  if (!belief || belief.steps.length !== line.steps.length) return line;
  return {
    ...line,
    steps: line.steps.map((step, index) => {
      const known = belief.steps[index];
      if (!known) return step;
      const { base, draws } = known;
      const draw = draws[(seed - 1) % draws.length];
      const drawn: Step = {
        ...step,
        capacity: draw.capacity,
        hands: Math.max(1, Math.round((draw.hands * step.hands) / base.hands)),
        variation: Math.max(0, draw.variation * (base.variation > 0 ? step.variation / base.variation : 1)),
        away: base.away > 0 ? (draw.away * step.away) / base.away : step.away,
        shape: draw.shape && base.away > 0 ? draw.shape.map((wait) => (wait * step.away) / base.away) : undefined,
        awaySpread: base.awaySpread > 0 ? (draw.awaySpread * step.awaySpread) / base.awaySpread : step.awaySpread,
      };
      const ratio = step.capacity / base.capacity;
      // A change of hands already moved capacity with it.
      return step.hands !== base.hands ? { ...drawn, capacity: draw.capacity * ratio } : scaleCapacity(drawn, ratio);
    }),
  };
}
