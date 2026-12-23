import { type Line } from "@/engine/line.ts";
import { type Change, type Lever, type Study, rankLevers } from "@/engine/study.ts";
import { changeText, days } from "@/engine/words.ts";
import { dye } from "@/glass/optics.ts";

/** A hundred beads, one for each item in a hundred, from the quickest to the slowest. */
export function Vial({ dots, patience, label }: { dots: number[]; patience: number; label: string }) {
  const rows = 4;
  return (
    <svg className="vial" viewBox="0 0 416 74" role="img" aria-label={label}>
      <path className="vial-glass" d="M20 5H396a16 16 0 0 1 16 16V53a16 16 0 0 1-16 16H20Q4 69 4 53V21Q4 5 20 5Z" />
      {dots.map((time, index) => {
        const column = Math.floor(index / rows);
        const row = index % rows;
        return <circle key={index} cx={20 + column * 15.6} cy={14.5 + row * 15 + (column % 2 ? 0 : 0)} r={6.9} fill={dye(time / patience)} />;
      })}
      {dots.map((_, index) => (
        <circle key={index} cx={18 + Math.floor(index / rows) * 15.6} cy={12.4 + (index % rows) * 15} r={1.7} fill="#fff" opacity={0.75} />
      ))}
      <path className="vial-mark" d="M347.3 0V74" />
    </svg>
  );
}

const sameChange = (left: Change, right: Change | null) => JSON.stringify(left) === JSON.stringify(right);

export default function Levers({ line, study, levers, patience, onTry }: { line: Line; study: Study; levers: Lever[]; patience: number; onTry: (change: Change) => void }) {
  const ranked = rankLevers(levers);
  const best = ranked[0]?.change ?? null;
  return (
    <ol className="levers">
      <li className="as-is">
        <div>
          <h3>As it is</h3>
          <p>85 in 100 are through in {days(study.spread.p85)}</p>
        </div>
        <Vial dots={study.spread.dots} patience={patience} label={`Half are through in ${days(study.spread.p50)}, 85 in 100 in ${days(study.spread.p85)}`} />
      </li>
      {ranked.map((lever) => {
        const real = lever.saved >= 0.05 && lever.saved > lever.margin;
        return (
          <li key={JSON.stringify(lever.change)} data-best={(sameChange(lever.change, best) && real) || undefined}>
            <div>
              <h3>{changeText(line, lever.change)}</h3>
              <p>
                {real ? (
                  <>
                    <b>{days(lever.saved)} sooner</b>, at {days(lever.spread.p85)}
                  </>
                ) : (
                  "Makes no real difference"
                )}
              </p>
            </div>
            <Vial dots={lever.spread.dots} patience={patience} label={`85 in 100 through in ${days(lever.spread.p85)}`} />
            <button type="button" className="turn" onClick={() => onTry(lever.change)}>
              Try it
            </button>
          </li>
        );
      })}
    </ol>
  );
}
