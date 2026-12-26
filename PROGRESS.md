# Progress

**Phase:** 3 Desk (phases 0, 1 and 2 are done)

## Done
- Phase 0: repo, working rules, pinned packages, Electron window under Playwright, `npm run verify`
- Phase 1: deck core and worklet, key lock, mixer graph, engine facade with all control behaviour, sandbox, 21 offline audio tests, 30 unit tests
- Phase 1: 12 practice tracks with true stems (`src/pack`)
- Phase 2: tempo, beatgrid, bar start, drift, key, loudness, waveform bands, 32 analysis tests

## Next
- Phase 2 rest: import of files (decode in the page, tags in main), storage, analysis worker
- Phase 3: desk

## Known bugs
- None known

## Notes
- Run vitest through `npm run test:*`; the scripts fix the lower-case drive letter that breaks it
- Audio tests render the real graph in `src/ui/lab.ts` (page `lab.html`, not packaged)
