import { type Line } from "@/engine/line.ts";
import { type Change, type Lever, type Study, rankLevers, worthOf } from "@/engine/study.ts";
import { changeText, days, odds } from "@/engine/words.ts";
import { dye } from "@/glass/optics.ts";

/** A hundred beads, one for each item in a hundred, from the quickest to the slowest. */
export function Vial({ dots, patience, label }: { dots: number[]; patience: number; label: string }) {
  const rows = 4;
  return (
    <svg className="vial" viewBox="0 0 416 74" role="img" aria-label={label}>
      <path className="vial-glass" d="M20 5H396a16 16 0 0 1 16 16V53a16 16 0 0 1-16 16H20Q4 69 4 53V21Q4 5 20 5Z" />
      {dots.map((time, index) => (
        <circle key={index} cx={20 + Math.floor(index / rows) * 15.6} cy={14.5 + (index % rows) * 15} r={6.9} fill={dye(time / patience)} />
      ))}
      {dots.map((_, index) => (
        <circle key={index} cx={18 + Math.floor(index / rows) * 15.6} cy={12.4 + (index % rows) * 15} r={1.7} fill="#fff" opacity={0.75} />
      ))}
      <path className="vial-mark" d="M347.3 0V74" />
    </svg>
  );
}

/** One bead for each line that fits the dates: solid where the change helped, hollow where it didn't. */
function Odds({ helped, runs }: Pick<Lever, "helped" | "runs">) {
  return (
    <svg className="odds" viewBox="0 0 326 40" role="img" aria-label={`Helped in ${helped} of ${runs}`}>
      {Array.from({ length: runs }, (_, index) => (
        <circle key={index} cx={8 + Math.floor(index / 2) * 16.2} cy={11 + (index % 2) * 17} r={6.6} data-helped={index < helped || undefined} />
      ))}
    </svg>
  );
}

const sameChange = (left: Change, right: Change | undefined) => JSON.stringify(left) === JSON.stringify(right);

export default function Levers({ line, study, levers, lead, onTry }: { line: Line; study: Study; levers: Lever[]; lead: Change | undefined; onTry: (change: Change) => void }) {
  const worth = worthOf(study.spread.p85);
  return (
    <ol className="levers">
      {rankLevers(levers).map((lever) => (
        <li key={JSON.stringify(lever.change)} data-best={sameChange(lever.change, lead) || undefined}>
          <div>
            <h3>{changeText(line, lever.change)}</h3>
            <p>
              {lever.high < worth ? (
                "Makes no real difference in any of them"
              ) : (
                <>
                  Slow items finish <b>{days(Math.max(0, lever.saved))}</b> sooner{lever.high - lever.low >= worth && `, somewhere between ${days(Math.max(0, lever.low))} and ${days(lever.high)}`}
                </>
              )}
            </p>
          </div>
          <div className="chance">
            <Odds helped={lever.helped} runs={lever.runs} />
            <p>{odds(lever)}</p>
          </div>
          <button type="button" className="turn" onClick={() => onTry(lever.change)}>
            Try it
          </button>
        </li>
      ))}
    </ol>
  );
}
