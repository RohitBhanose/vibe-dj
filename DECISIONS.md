# Decisions

- TypeScript is pinned at 6.0.3, not 7.x, because typescript-eslint 8.77 supports only versions below 6.1.
- better-sqlite3 13 ships N-API prebuilt binaries, so no rebuild for Electron is needed and the JSON fallback is not used.
- The deck transport (position, loops, slip, scratch) is one plain TypeScript class used by the audio worklet and by the test simulator, so bots exercise the same code he plays on.
- Stems use `demucs` 4.1.0 (maintained, MIT) with PyTorch 2.16 for CUDA 13.2. The uv lock covers Windows only.
- Package caches (npm, uv, Electron) are kept inside this folder, to respect "stay inside this project folder".
- Watching for speed: independent suites run in parallel; the 30-minute endurance run stays at 30 minutes because section 14 requires it, and runs in the background.
- Key lock uses signalsmith-stretch, called directly from the deck worklet with a window around the wanted position. It met every limit (under 0.1 cents, under 3 ms), so the WSOLA fallback was not needed.
- For the first 125 ms after a jump the deck plays plain varispeed while the stretcher fills up, then blends over. Attacks stay exact and there is no CPU spike. Loops under 0.25 s also use varispeed.
- A jump fades the old sound out over 5 ms but fades the new one in over 2 ms, so a kick on a cue point keeps its punch.
- The Cut effect runs inside the deck worklet instead of after the filter, because only there is it locked to the beat to the sample.
- The upper EQ crossover is 48 dB per octave, so a closed band drops at least 40 dB next to the split as well.
- The three decks (two and the hidden sandbox deck) share three reverb rooms instead of owning their own, to save CPU.
- The mixer and the limiter look-ahead delay both decks by the same 3.2 ms. It cancels out between decks and is part of the output latency in tap drills.
- Signalling in audio tests waits for an acknowledgement from the audio thread, never for a fixed time.
