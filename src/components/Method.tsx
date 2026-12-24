import { closedFormChecks } from "@/engine/checks.ts";
import { exampleSource } from "@/engine/example.ts";

type Calibration = {
  cases: number;
  held: Record<"capacity" | "hands" | "variation" | "away", number | null>;
  busyCases: number;
  busyCapacityError: number;
  bands: { from: number; to: number; changes: number; stated: number; helped: number | null }[];
  advised: number;
  advisedHelped: number;
  shareOfBest: number;
};
type Benchmark = { planned: number; ran: number; streams: number; items: number; better: number; close: number; failed: number; model: number; resample: number; medianRatio: number; covered: number; coveredResample: number };

const percent = (value: number) => `${Math.round(value * 100)}%`;
const count = (value: number) => value.toLocaleString("en-GB");
const figure = (value: number) => value.toFixed(3);

/** How it works, how it was tested, and where it stops being true. Rendered once, at build. */
export default function Method({ calibration, benchmark }: { calibration: Calibration; benchmark: Benchmark }) {
  const { held, bands } = calibration;
  return (
    <section className="words" aria-label="How it works and how it was tested">
      <div>
        <h2>How it gets a line out of two dates</h2>
        <p>
          For each step it makes up a line: how much it clears, how many items it works on at once, how uneven the jobs are, how long items wait on somebody else. It runs your real arrivals through that line and looks at the dates that come out. Lines whose dates look like yours survive.
        </p>
        <p>
          What gives capacity away is a crowd. If items that arrive on a busy week take longer, they are waiting for each other. If they don&rsquo;t, more people won&rsquo;t help.
        </p>
        <p>
          The method is approximate Bayesian computation. The code and every test are <a href="https://github.com/fortunexbt/queueglass">on GitHub</a>.
        </p>
      </div>
      <div>
        <h2>Lines where I knew the answer</h2>
        <p>
          I made {calibration.cases} lines, kept only the dates, and asked for the line back. The true capacity was inside the range on {Math.round((held.capacity ?? 0) * calibration.cases)} of them, where ranges meant to hold nine times in ten should manage about {Math.round(calibration.cases * 0.9)}. On the {calibration.busyCases} that were at least 70% busy, the middle guess was typically {percent(calibration.busyCapacityError)} off. That is a small test, so read it as a sanity check.
        </p>
        <table>
          <caption>Did a change help as often as it said it would?</caption>
          <thead>
            <tr>
              <th scope="col">Odds it gave</th>
              <th scope="col">Changes</th>
              <th scope="col">Really helped</th>
            </tr>
          </thead>
          <tbody>
            {bands.map((band) => (
              <tr key={band.from}>
                <td>{band.from === 0 ? "Under 10%" : band.to === 1 ? "90% or more" : `${percent(band.from)} to ${percent(band.to)}`}</td>
                <td>{band.changes}</td>
                <td>{band.helped === null ? "none" : percent(band.helped)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          It recommended a change on {calibration.advised} of the lines, and on {Math.round(calibration.advisedHelped * calibration.advised)} of those the change really helped. Together they saved {percent(calibration.shareOfBest)} of what the best single change on each line would have.
        </p>
      </div>
      <div>
        <h2>Real records, with the end hidden</h2>
        <p>
          New York publishes when each 311 request was opened and closed. A rule fixed in advance picked {benchmark.planned} streams of requests from 2023, and I stopped after {benchmark.ran} of them. {benchmark.streams} had enough later requests to score. I inferred each line from the first 60% of its requests and forecast {count(benchmark.items)} later ones.
        </p>
        <p>
          The usual way to forecast is to reuse past times, and on average it did better: {benchmark.resample.toFixed(1)} days off against {benchmark.model.toFixed(1)}. The inferred line won on {benchmark.better} of the {benchmark.streams} and came within 10% on {benchmark.close}. So if all you want is a forecast, reuse past times. The line adds a reason, and something you can change.
        </p>
        <p>
          On {benchmark.failed} of them it was clearly worse. In the worst one, requests more than doubled and the waits didn&rsquo;t move. Most likely more people were sent, and a line with a fixed capacity can&rsquo;t describe that. Your own dates get the same hidden-end test, and if a step fails it the page says so and gives no advice.
        </p>
      </div>
      <div>
        <h2>Where it stops being true</h2>
        <p>Items are taken oldest first. If your team picks favourites, the slow items here will look quicker than yours.</p>
        <p>Holidays, sick days and new hires aren&rsquo;t in the model. It sees one steady line across the whole record.</p>
        <p>The dates often can&rsquo;t tell ten people working slowly from ten people waiting on a reply. That is why every change comes with odds.</p>
        <p>Under about 200 items the ranges are wide enough to be little use. I haven&rsquo;t tested lines of several steps against a known truth, only single steps.</p>
      </div>
      <div>
        <h2>Against exact answers</h2>
        <p>Queueing theory has exact results for some simple lines. These are the simulator&rsquo;s averages over 60 runs of 1,000 days, worked out when this page was built.</p>
        <table>
          <thead>
            <tr>
              <th scope="col">What</th>
              <th scope="col">Exact</th>
              <th scope="col">Simulated</th>
            </tr>
          </thead>
          <tbody>
            {closedFormChecks(60).map((check) => (
              <tr key={check.name}>
                <td>{check.name}</td>
                <td>
                  {figure(check.exact)} {check.unit}
                </td>
                <td>
                  {figure(check.simulated)} ± {figure(check.margin)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <h2>The trees</h2>
        <p>{exampleSource.what}</p>
        <p>
          Source: NYC Parks, <a href="https://data.cityofnewyork.us/d/mu46-p9is">Forestry Service Requests</a> and <a href="https://data.cityofnewyork.us/d/4pt5-3vv4">Forestry Inspections</a>, downloaded {exampleSource.downloaded}. I kept the dates and dropped everything else. The city publishes this data without restrictions on its use and doesn&rsquo;t vouch for this page.
        </p>
      </div>
      <footer>
        <p>
          Made by <a href="https://github.com/fortunexbt">fortunexbt</a>. Your dates never leave this tab: there is no server, no account and no tracking.
        </p>
        <p>
          <a href="https://fortunexbt.com/support">Support this project</a>
        </p>
      </footer>
    </section>
  );
}
