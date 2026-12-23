import { type LimitPoint, kneeOf } from "@/engine/study.ts";
import { days, number } from "@/engine/words.ts";
import { dye } from "@/glass/optics.ts";

/** What a WIP limit costs and buys: one tube per limit, filled to the output it keeps. */
export default function LimitTrade({ limits, limit, patience, onLimit }: { limits: LimitPoint[]; limit: number | null; patience: number; onLimit: (limit: number | null) => void }) {
  const knee = kneeOf(limits);
  const most = limits.at(-1)!;
  // The current limit may fall between two that were run.
  const near = limit === null ? null : limits.reduce((best, point) => (Math.abs(Math.log(point.limit / limit)) < Math.abs(Math.log(best.limit / limit)) ? point : best), limits[0]);
  return (
    <div className="limits">
      <div className="tubes" role="group" aria-label="Most items at each step after the first">
        {limits.map((point) => (
          <button key={point.limit} type="button" aria-pressed={near === point} onClick={() => onLimit(point.limit === limit ? null : point.limit)} aria-label={`Limit ${point.limit}: ${Math.round(point.share * 100)}% of the output, ${days(point.days)} in the line`}>
            <span className="tube">
              <i style={{ height: `${point.share * 100}%`, background: dye(point.days / patience, 0.9) }} />
            </span>
            <b>{point.limit}</b>
          </button>
        ))}
      </div>
      <p className="axis-note">Each tube is a limit. Its level is the output that limit keeps, and its colour is how long items stay in the line once started.</p>
      <p className="reading">
        A limit of {knee.limit} keeps {Math.round(knee.share * 100)}% of the output, {number(knee.perWeek)} a week, with items in the line for {days(knee.days)}. Below that, steps run dry
        {most.limit > knee.limit && most.days > knee.days + 0.05 ? `. Above it, items sit longer (${days(most.days)} at ${most.limit}) for little extra output.` : "."}
      </p>
      {limit !== null && (
        <button type="button" className="plain" onClick={() => onLimit(null)}>
          Remove the limit of {limit}
        </button>
      )}
    </div>
  );
}
