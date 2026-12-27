# Progress

**Phase:** 9 Finish (phases 0 to 8 are done)

## Done
- Phase 0: repo, working rules, pinned packages, Electron window under Playwright, `npm run verify`
- Phase 1: deck core and worklet, key lock, mixer graph, engine facade with all control behaviour, sandbox, 21 offline audio tests, 30 unit tests
- Phase 1: 12 practice tracks with true stems (`src/pack`)
- Phase 2: tempo, beatgrid, bar start, drift, key, loudness, waveform bands, 32 analysis tests
- Phase 2: storage with backup and recovery, import with tags, stem separator (GPU, tested on a clip), rough split, stem queue
- Phase 3: commands (`src/script`), control registry, pads, browser, grid editor, desk screen looked at in 1920x1080, 1536x816 (his laptop at 125%) and 1280x720
- Phase 3: real app tests for every button, knob, jog wheel and shortcut, import, relocation, recovery, 2,000 tracks, 144 fps

- Phase 4: judge, nine techniques, scores, coach sentences, skill bars, each technique with a near miss (`tests/unit/judge.test.ts`)
- Phase 5: drills 1.1 to 3.3 with demos, good and bad bots at 3 star levels, Gig 1, recording with timeline, replay, recordings page, home map with four venues, sessions, tap calibration
- Phase 5: real app from first launch to the end of level 1 with mouse and keyboard, and a short gig that is recorded, replayed and lights the next venue
- Phase 6: levels 4 to 6 (`mixer.ts`, `ears.ts`, `loops.ts`), Gig 2, chaos mode in free play, good and bad bots for all of it
- Phase 7: levels 7 to 9 (`club.ts`, `parts.ts`, `scratch.ts`, shared moves in `moves.ts`), Gig 3, scratching passed with a real mouse and N
- Phase 8: levels 10 to 12 (`prep.ts`, `yours.ts`, `saves.ts`), Gig 4 with faults, good and bad bots for all of it
- Phase 8: editors for beatgrid, custom pads, keys, MIDI and the plan of a night, each button pressed by mouse and keyboard in the real app (`07-editors`)
- Phase 8: settings, help, graduation, "Moving to VirtualDJ", each used in the real app (`08-pages`), screenshots looked at in 1536x816 and 1280x720
- Phase 9: installer and portable app (`npm run dist`), both unpacked, started and heard by `scripts/check-package.mjs`
- Phase 9: endurance script (2 minutes passed, 30 still to do), README
- Phase 9: tests that carry D4 (`demos`, `10-watch-me`), D6 and D7 (`words`), E4 (`09-alone`); all 48 demos passed in the real app in real time
- Phase 9: played through from a first launch to the offer of Gig 1 by always pressing the big button, all levels 1 to 3 at 1 and 2 stars; twelve weak moments fixed (see DECISIONS.md)
- Phase 9: all 39 screens and every first card of a level looked at in 1920x1080 and 1280x720; `11-small-window` opens all 48 drills at 1280x720 and checks that the card fits and the thing to press glows in sight

## Next
- Phase 9: 30-minute endurance run, `npm run dist`, `npm run verify`, ACCEPTANCE.md

## Known bugs
- None known

## Notes
- Run vitest through `npm run test:*`; the scripts fix the lower-case drive letter that breaks it
- Audio tests render the real graph in `src/ui/lab.ts` (page `lab.html`, not packaged)
