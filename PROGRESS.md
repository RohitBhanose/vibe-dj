# Progress

**Phase:** 3 Desk (phases 0, 1 and 2 are done)

## Done
- Phase 0: repo, working rules, pinned packages, Electron window under Playwright, `npm run verify`
- Phase 1: deck core and worklet, key lock, mixer graph, engine facade with all control behaviour, sandbox, 21 offline audio tests, 30 unit tests
- Phase 1: 12 practice tracks with true stems (`src/pack`)
- Phase 2: tempo, beatgrid, bar start, drift, key, loudness, waveform bands, 32 analysis tests
- Phase 2: storage with backup and recovery, import with tags, stem separator (GPU, tested on a clip), rough split, stem queue
- Phase 3: commands (`src/script`), control registry, pads, browser, grid editor, desk screen looked at in 1920x1080, 1536x816 (his laptop at 125%) and 1280x720

## Next
- Phase 3 tests in the real app: every control, every shortcut, import, 2,000 tracks
- Phase 4: judge

## Known bugs
- None known

## Notes
- Run vitest through `npm run test:*`; the scripts fix the lower-case drive letter that breaks it
- Audio tests render the real graph in `src/ui/lab.ts` (page `lab.html`, not packaged)
