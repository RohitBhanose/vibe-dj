# Decisions

- TypeScript is pinned at 6.0.3, not 7.x, because typescript-eslint 8.77 supports only versions below 6.1.
- better-sqlite3 13 ships N-API prebuilt binaries, so no rebuild for Electron is needed and the JSON fallback is not used.
- The deck transport (position, loops, slip, scratch) is one plain TypeScript class used by the audio worklet and by the test simulator, so bots exercise the same code he plays on.
- Stems use `demucs` 4.1.0 (maintained, MIT) with PyTorch 2.16 for CUDA 13.2. The uv lock covers Windows only.
- Package caches (npm, uv, Electron) are kept inside this folder, to respect "stay inside this project folder".
- Watching for speed: independent suites run in parallel; the 30-minute endurance run stays at 30 minutes because section 14 requires it, and runs in the background.
