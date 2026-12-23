# Contributing

Queueglass accepts changes that keep every number on screen traceable to an input or a run.

1. Run `npm ci` and `npm run verify`.
2. If the page changed, build it, start it on port 4173 and run `npm run test:browser`. Look at the screenshots in `output/`.
3. An engine change needs a test that would fail if it were wrong. If the inference changed, rerun `scripts/calibrate.ts` and `scripts/benchmark.ts`, and commit the new results even when they are worse.
4. New data comes from its official publisher under terms that allow redistribution. Commit the script that builds it, and add its source, terms, date and SHA-256 to `data/README.md`. Don't add invented records.

Useful next steps: holidays in the calendar, a capacity that changes over time, and simulated lines of several steps in `scripts/calibrate.ts`.
