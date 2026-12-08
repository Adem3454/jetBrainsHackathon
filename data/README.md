# GRID aggregates

This directory is for coarse aggregate results only. The generated `aggregates/lol.json` is derived from the GRID Sky's The Limit 2026 data under its hackathon license and is **not covered by this repository's MIT license**. It contains no per-game records or feed excerpts.

To regenerate the aggregates, clone the official GRID starter repository next to this project as `../stl-hackathon-2026-grid-starter` (or point `STL_DATA_DIR` to its location), then run:

```powershell
$env:STL_DATA_DIR = '..\stl-hackathon-2026-grid-starter'
npm run build:aggregates
```

The build reads LoL feeds as streams, uses only each feed session's final full state, and includes only valid, finished games. The `2026` scope is patch 16.x; `all` includes every available patch. Each scope includes game and series totals plus draft-coverage counts so games missing a final full state or structured draft are visible. Team/champion counts below three are suppressed, including complementary values that could expose small counts across the overlapping scopes. Keep the source feeds, metadata tables, extracts, and caches outside this repository; only coarse aggregates may be committed.