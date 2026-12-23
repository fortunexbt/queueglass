# Data

Everything here is built by a script in this repository from tables on [NYC Open Data](https://opendata.cityofnewyork.us/). NYC Administrative Code [23-502(d)](https://nycadmincode.readthedocs.io/t23/c05/index.html) makes public data sets available without "license requirement or restrictions on their use", and lets the city ask that the source, version and changes are stated. The city doesn't vouch for any of this.

## nyc-tree-hazards-2023.csv

One row per report of a dangerous tree on Staten Island in 2023: the day it was reported and the day an inspector first looked.

- **Source:** Department of Parks and Recreation, [Forestry Service Requests](https://data.cityofnewyork.us/d/mu46-p9is) (`mu46-p9is`) and [Forestry Inspections](https://data.cityofnewyork.us/d/4pt5-3vv4) (`4pt5-3vv4`)
- **Downloaded:** 23 December 2026
- **Changes:** kept category Hazard in one borough, joined each request to its earliest inspection, dropped requests closed without one, dropped every column but the two dates, and blanked inspections after 31 December 2023
- **SHA-256:** `4fa87a9146bfb3364b4e3408caea326243fd60fb834a08634d6db6211047d62a`
- **Rebuild:** `node scripts/derive-trees.mjs`. The city updates these tables, so a later download can differ.

## benchmark-311.json

Results only. The inferred line against reusing past times, on [311 Service Requests](https://data.cityofnewyork.us/d/erm2-nwe9) (`erm2-nwe9`) created in 2023 and downloaded on 23 December 2026. A rule in `scripts/fetch-311.mjs` picked 133 streams. The run was stopped after 88.

- **Rebuild:** `node scripts/fetch-311.mjs <folder>`, then `node scripts/benchmark.ts <folder>`

## calibration.json

Results only. Simulated steps with a known answer, 17 of a planned 100.

- **Rebuild:** `node scripts/calibrate.ts <folder> 100`
