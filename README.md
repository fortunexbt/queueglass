# queueglass

See why your team is slow, and what one change would do.

Give queueglass the dates your tickets were opened and closed. It works out the line behind them: which days it runs, how much it can clear, how many items it handles at once, and how long items sit out of anyone's hands. Then it tries one change at a time and tells you the odds that each one helps.

**Zero dependencies.** The page is plain TypeScript on the browser's own features: no framework, no third-party packages, nothing loaded from another server. Node builds it on its own. TypeScript, Biome and Playwright check and test the code, and nothing of theirs ships.

![queueglass on tree reports from New York. Beads wait in a glass vessel behind a blue tap, under a one-sentence verdict.](docs/queueglass.webp)

## Try it

Open <https://queueglass.vercel.app>. Drag a blue tap to change a step's capacity, or turn its working days on and off. For your own line, drop in an export from Jira, Linear or GitHub. A created and a closed date per item is enough, and each date column in between adds a step. Without closing dates, paste daily counts and describe the steps yourself.

Everything runs in the tab. A share link keeps the line after the `#`, which browsers don't send to a server. It holds the line and a dozen of the versions that fitted, never the dates of single items. Links from version 2 still open.

To run it locally on Node.js 24:

```bash
npm ci
npm run dev
```

## How it works

[`infer.ts`](src/engine/infer.ts) makes up lines, runs your real arrivals through each, and keeps the ones whose dates look like yours. This is approximate Bayesian computation with regression adjustment. It returns 40 lines that fit, not one, so what the dates can't settle stays visibly unsettled.

[`simulate.ts`](src/engine/simulate.ts) runs every item through every step in continuous time, with working days, parallel hands, uneven job sizes, skipped steps and WIP limits. Every change is rerun on all 40 lines with the same jobs in the same order, so luck cancels out.

[`src/glass`](src/glass) draws one of those runs. A bubble is an item out of anyone's hands. A solid bead is waiting its turn, and it darkens as it waits. Which vessel a bead is in, and when it may leave, comes from the run.

## Does it work?

**Against exact answers.** The simulator matches the closed-form results for M/M/1, M/M/c, a tandem line, fixed job sizes and a two-step line with a limit. `npm test` checks them.

**Against lines I made up.** On 17 simulated steps, the true capacity was inside the 90% range on 16. Of the changes it gave 90% odds or more, 13 of 14 really helped. Of the ones it gave under 10%, 1 of 14 did. Seventeen is a small test: I planned 100 and stopped early. [`calibrate.ts`](scripts/calibrate.ts) picks up where it left off.

**Against real records.** A fixed rule picked 133 streams of New York 311 requests. I stopped after 88, and 80 had enough later requests to score. On those, I inferred each line from the first 60% and forecast 29,700 later requests. Reusing past times, the usual way, did better on average: 4.8 days off against 5.3. The inferred line won on 36 streams and came within 10% on 63. So for a forecast alone, reuse past times. The line adds a reason, and something you can change.

It was clearly worse on 10 of the 80. In the worst one, requests more than doubled and waits didn't move, which a line with a fixed capacity can't do. Your own dates get the same test, and when a step fails it the page says so and gives no advice.

Not tested: lines of several steps against a known truth, and whether a change it recommends works on a real team.

## Data

The example is every report of a dangerous tree in one New York borough in 2023. [`data/README.md`](data/README.md) has the sources, terms, checksums and the script for each file.

If Queueglass is useful to you, you can [support this project](https://fortunexbt.com/support).

Queueglass is MIT licensed. The typeface, Jost, is a file in [`src/fonts`](src/fonts) under the SIL Open Font License. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to propose changes.
