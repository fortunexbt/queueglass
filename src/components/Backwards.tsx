import { type Belief } from "@/engine/belief.ts";
import { type Line } from "@/engine/line.ts";
import { type Report } from "@/engine/understand.ts";
import { checkText, traitTexts } from "@/engine/words.ts";

/**
 * What the dates gave away about each step. Every tick is one step that fits the record, so
 * a tight cluster is something the dates settle and a smear is something they don't.
 */
export default function Backwards({ line, belief, report }: { line: Line; belief: Belief; report: Report | null }) {
  return (
    <div className="backwards">
      {line.steps.map((step, index) => {
        const known = belief.steps[index];
        if (!known) return null;
        const check = report?.backtests[index];
        return (
          <article key={index}>
            <h3>{step.name}</h3>
            <dl>
              {traitTexts(line, index, known.draws).map(({ name, text, ticks, from, to }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {text}
                    <svg viewBox="0 0 300 26" preserveAspectRatio="none" aria-hidden="true">
                      <path className="scale" d="M0 25H300" />
                      <path className="ticks" d={ticks.map((at) => `M${(2 + at * 296).toFixed(1)} 3V25`).join("")} />
                    </svg>
                    <span aria-hidden="true">
                      <i>{from}</i>
                      <i>{to}</i>
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
            {report && <p className="check">{checkText(check ?? null)}</p>}
          </article>
        );
      })}
    </div>
  );
}
