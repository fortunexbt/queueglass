# Changelog

## 3.1.0 (2026-12-24)

- No third-party code ships any more. Next.js and React are replaced by plain TypeScript and the DOM, and Node builds the page on its own.
- Shared links open the line they describe again. Since 3.0.0 the page reloaded the link over and over and kept showing the example's answers.
- Taking a step out of a line no longer crashes the page.

## 3.0.0 (2026-12-23)

- Works out the line from created and closed dates alone: working days, capacity, items handled at once, job variation and time out of anyone's hands, each with a range.
- Ranks single changes by the odds that they help, rerun on 40 lines that fit the dates.
- Hides the last part of your record, forecasts it, and withholds advice when a step fails that test.
- New engine: items move in continuous time with working days, parallel hands, uneven jobs, skipped steps and WIP limits, checked against exact queueing results.
- Forecasts when new work will be done, draws the load curve for your own step, and shows what each WIP limit costs.
- The line is now glass on a light table, drawn in WebGL2, with taps you can drag. Works on a phone, top to bottom.
- The example is now tree reports from New York. The BPI 2019 example is gone, because it only had daily counts and the new engine works from item dates.
- Version 2 share links still open.

## 2.1.0 (2026-11-18)

- The replay is now the first thing on the page. The verdict, the line, playback and the scrubber all fit in a 1280 by 800 screen.
- Each step is a sight glass. Waiting items stack inside it, and the ones that were ready but could not move are marked in yellow. The bottleneck is taped off.
- The running totals read as one sentence under the replay.
- A light frosted look with one typeface, Archivo, replaces the dark condensed design. New favicon, Open Graph image and README screenshot.

## 2.0.0 (2026-10-23)

- Queueglass now replays a team's own line: 2 to 8 named steps with measured throughput, an optional WIP limit, and real arrivals pasted as counts or as the Created column of a Jira, Linear or GitHub export.
- The headline names the step that limits flow, when the backlog peaks and clears, and what one more unit of capacity at that step changes, from a full rerun. A table reruns +1 at every step.
- The line lives in the URL fragment, so it never reaches a server.
- Added a worked example from the BPI Challenge 2019 log (CC BY 4.0) with its derivation script and derived CSV.
- Removed the Steady, Burst and Cascade presets, seeds and random arrivals, the unshown event log, compute units, the claim scan and the split-flap text.

## 1.1.0 (2026-10-22)

- Rebuilt the interface as a departure-board flow: items move between steps, the bottleneck is highlighted and blocked steps are marked.
- Added a scrubbable 60-tick replay with per-step queue lanes and a table view.
- Added Steady, Burst and Cascading failure presets, plus arrival and capacity controls that travel in the share link.
- Reworked the model: downstream-first service, bounded buffers in the cascade, a bottleneck rule and precomputed runs.

## 1.0.0 — 2026-07-22

- Reframed an unsafe theatrical dashboard as an explicitly synthetic deterministic systems lab.
- Removed unsupported monetary, staffing, performance, uptime, accuracy, funnel, external-service, and identity-like content.
- Added three seed-replayable queue scenarios, a canvas topology, time/text automation hooks, and responsive controls.
- Added replay, conservation, pressure, retry, and seed tests; current lint/type/build tooling; CI; truth/secret scans; MIT documentation; and an asserted real-browser capture.
