# Progress

**Phase:** 9 Finish (phases 0 to 8 are done)

## Done
- Phase 0: repo, working rules, pinned packages, Electron window under Playwright, `npm run verify`
- Phase 1: deck core and worklet, key lock, mixer graph, engine facade with all control behaviour, sandbox, 21 offline audio tests, 30 unit tests
- Phase 1: 12 practice tracks with true stems (`src/pack`)
- Phase 2: tempo, beatgrid, bar start, drift, key, loudness, waveform bands, 32 analysis tests
- Phase 2: storage with backup and recovery, import with tags, stem separator (GPU, tested on a clip), rough split, stem queue
- Phase 3: commands (`src/script`), control registry, pads, browser, grid editor, desk screen looked at in 1920x1080, 1536x816 (my laptop at 125%) and 1280x720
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
- Phase 9: the whole app played through as the player by always pressing the big button: levels 1 to 12 at 1 and 2 stars in the real app, to the first minute of each gig. The weakest moments are listed below and fixed
- Phase 9: first 30-minute endurance run: everything passed except one dropout of 10 ms while both decks loaded. The audio thread was copying 90 MB per song. The copy is now made on the main thread and handed over (`01-controls`, test E6)
- Phase 9: second endurance run: clean for 10 minutes, then 36,000 dropouts once another window was in front. Windows 11 ran the app at a sixth of its speed. The app now asks Windows never to slow it down (`src/main/full-speed.ts`, test `12-in-front`), and the endurance run spends two thirds of its time behind another window
- Phase 9: stems of an unknown song made on the RTX 4050 through the app in 29 s, and heard on the deck
- Phase 9: all 39 screens and every first card of a level looked at in 1920x1080 and 1280x720; `11-small-window` opens every drill at 1280x720 and checks that the card fits and the thing to press glows in sight

- Phase 9: new on 27 December: the player picks the songs, the app teaches the handling. Four or more usable songs of their own replace the practice songs (`src/lessons/cast.ts`, tests `own-songs`, `own-choice`, `13-own-songs`). Before a drill the player loads any song on a deck or chooses a list. 10.2, 10.3 and 12.3 teach search, lists and the set list, never what to play
- Phase 9: the player's own songs also in 6.5 and levels 8 and 9 once they have stems. `src/lessons/voice.ts` hears where somebody sings. Only 10.1 always plays a practice song
- Phase 9: a fresh review of the own-songs work found seven faults, all fixed with tests: 5.4 with songs in double time, a moved folder, two folders of one name, "Practice songs" ignored by an older choice, thousands of songs, wrong words about "4 needed", silence about a missing second song
- Phase 9: all 48 demos passed in the real app in real time with 12 songs from files
- Phase 9: the card of a drill that needs stems makes them itself ("Make stems"), tried on the RTX 4050: two songs in 23 s. A rough split stays until better stems are complete, and a gig pauses the separator
- Phase 9: every text compared with what the app does (second review). Texts that only fitted the practice songs are gone, the coach speaks only of what is on the desk

- Phase 9: five gaps in the tests closed (`14-details`): song overview, every part of the set list, Space in tap drills, Shift-click on a pad, the app without the separator. They showed that a jump with Quantize on could land up to a beat away. It now takes the nearest place in time
- Phase 9: two fresh looks at all 54 screens per size. Fixed: glow boxes that crossed each other, uneven rows of pad tabs, wrong words about the length a song needs, a message that named one of two songs without stems, a squeezed song list beside wide cards at 1280x720
- Phase 9: two 15-minute endurance runs failed: they lost about four and two seconds of sound, in bursts, while other programs were busy. The app now goes before other programs (`src/main/full-speed.ts`, test `12-in-front`, check `npm run busy`: 0, 0 and 1 lost blocks beside 0, 16 and 32 busy programs)
- Phase 9: two later 15-minute runs lost one block each (21 ms after 15 minutes, one block after 4.8), both times while new songs were loaded. A real second window now takes the front in that run (`scripts/other-window.mjs`)
- Phase 9: I pressed Play and nothing happened: my main sound device was gone while the app was open, and the sound clock stood still. The app now follows devices that come and go and starts a stopped clock again (`src/ui/outputs.ts`, test `08-pages` "A5 Play still works when the sound device is pulled out")

- 31 December: my own songs did not sound together after Sync. Four causes, all fixed: the beat of real songs was often misheard, the sound delay was ignored by lines, counters and Play, loading a song changed the speed of the one that was playing, and songs with a cut or a tempo switch fell out of step (tests `real`, `beat-fix`, `engine`)
- 31 December: "Beat off?" on each deck puts a wrong beat right in a few seconds: tap along, or move the click (`07-editors`). "Beat unsure" marks the songs that need it
- 31 December: moved songs are found again by themselves, and one button adds the new songs of the Music folder (`13-own-songs`). Two own songs are enough to keep the practice songs out
- 31 December: two more faults found on the way: a song taken off a deck while it was loading came back, and long titles with a cover pushed Load and Sync out of sight on small screens (`13-own-songs`)
- 31 December: ready for everyone: GNU AGPL 3.0, `THIRD_PARTY.md`, README for everyone, comments that speak of the player. A fresh clone was installed, tested and started

- 31 December: the short gaps a few seconds after loading a song are fixed. The audio thread freed the old song and stood still for up to 28 ms. Now it gives the memory back and the next song uses it (`song-memory`, `01-controls` E6)

- 31 December: Acapella and Instrumental on each deck, Kick and Hi-hat on the Stems pads. Pressing one on a song in one piece takes it apart while it plays, and the parts join without a stop (`parts`, `15-parts`, tried on the RTX 4050 with a song of the player's)
- 31 December: the freeze is fixed. Load pressed ten times stopped the picture for up to 2.9 s, now for about 0.1 s (`15-parts`)
- 31 December: a full screen button in the top right corner of every page, also with F11 (`17-full-screen`)
- 31 December: Pairs on the map. A playlist (link of Apple Music or YouTube, songs copied in Spotify, a list, a CSV file, own songs) becomes pairs to mix or for a mashup, by tempo, key, genre and mood. Try it puts a pair on the desk. Tried with the real services: 100 songs of an Apple Music playlist, four songs from Spotify, six pasted names (`pairs`, `pairs-session`, `lookup`, `16-pairs`)
- 31 December: the settings and the README say exactly what goes online: only a search in Pairs, with a playlist link or the names of songs. The README badge says that the lessons and the desk work offline
- 31 December: version 1.1.0. Pairs reads the link of a public Spotify playlist, up to 100 songs. Tried with the real page: 50 songs in 2 seconds (`lookup`, `16-pairs`)
- 31 December: bars while songs load, on the decks, while songs are added and in Pairs (`18-loading`)

## Next
- `ACCEPTANCE.md` is not filled in, and `npm run verify` has not run as one piece on the final code

## Weakest moments of the play-through, all fixed
1. Passing a level said "Level 2 is open" and not what had joined the desk. Now the card names it, and the new gear glows.
2. Steps lit the Play or Sync of the song the room was hearing, or a pad while another pad page was up.
3. Skill bars fell for things a drill never asked for: Tempo at 0 after a clean echo out, Flow at 19 after the very first drill.
4. An evening of drills did not count for the week.
5. Volume faders and crossfader had no names on the first desk.
6. "Not analysed yet" stood on every practice song during the first minutes.
7. "Click over the song" and some drill titles were out of sight at 1280x720.
8. After "Build a crate" the next drills showed only the four songs of that list, with no way back.
9. Titles and genres were cut off in lists on my own laptop.
10. Texts that left the player guessing: "to it" in 1.3, no "press" in 2.3, "Saved after 1 seconds", "Pick a song below" while one was loading.

## Known bugs
- Pairs: reading a YouTube playlist is only tested with answers written after Google's documentation. Nobody has tried it with a real key yet
- Pairs: ReccoBeats is slow and does not know many new songs. Of 100 songs in an Indian chart it knew 28 after about two and a half minutes
- 31 December: the knob test in `01-controls` failed once in a full run (one of three mouse steps missing, 0.13 for 0.2). It then passed 44 times out of 44, alone and under load. The cause is not known
- 31 December: `04-first-hour` ran out of its 4 minutes once, in a full run during which the app was also being built and packaged. Before and after that it passed in 1.3 minutes. Where it stood still is not known, so do not build while the e2e suite runs
- 31 December: a 15-minute endurance run stopped after 5.7 minutes with one gap of 351 ms, while Windows Update was installing packages. The cause is not proven. E6 is still open: the run on the fixed code was stopped before its end
- 31 December, about 16:30: closing the app took more than 25 seconds on this laptop, in an earlier build just as in the new one, while other programs were busy. Windows was still clearing the memory of a process that had ended. In the full runs before that it closed at once. The last test of `16-pairs` ran out of time because of it. Later the same day the whole e2e suite passed on 1.1.0, 90 of 90 in one run. Never run two suites at once: they share `.tmp` and spoil each other

## Notes
- Do not run the audio and e2e suites at the same time: the seed step of e2e deletes `.tmp/data/run-*`, which the audio tests use
- Run vitest through `npm run test:*`; the scripts fix the lower-case drive letter that breaks it
- Audio tests render the real graph in `src/ui/lab.ts` (page `lab.html`, not packaged)
