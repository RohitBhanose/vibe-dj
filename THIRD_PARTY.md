# Third-party software

VIBE DJ itself is under the [GNU AGPL 3.0](LICENSE). The built app also contains the parts below, which keep their own licences. Their full licence texts are in the `licences` folder next to the installed app, and in `node_modules` after `npm install`.

| Part | Used for | Licence |
| --- | --- | --- |
| [Electron](https://github.com/electron/electron), with Chromium and FFmpeg | The app window, decoding songs | MIT, and those in `LICENSES.chromium.html` |
| [React](https://github.com/facebook/react) | The interface | MIT |
| [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | Progress and library | MIT |
| [koffi](https://koffi.dev) | One call to Windows | MIT |
| [music-metadata](https://github.com/Borewit/music-metadata) | Song tags and covers | MIT |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) | Changing tempo without changing pitch. Its core is in `src/audio/vendor` | MIT |
| [lamejs](https://www.npmjs.com/package/@breezystack/lamejs) | Saving recordings as MP3 | LGPL-3.0 |
| [Archivo](https://github.com/Omnibus-Type/Archivo) | The typeface | OFL-1.1 |

lamejs is used unchanged. To use another version of it, change it in `package.json` and run `npm install` and `npm run dist`.

The page Pairs asks these services, and only when the player presses the button: the iTunes Search API and public playlist pages of Apple, the page of Spotify that shows a public playlist on other websites, [MusicBrainz](https://musicbrainz.org) (its core data is in the public domain, CC0), [ReccoBeats](https://reccobeats.com) and the YouTube Data API. VIBE DJ has no connection with any of them.

Not part of the app, and only downloaded by `npm run stems:setup`: [Demucs](https://github.com/adefossez/demucs) with its models, and [PyTorch](https://pytorch.org).

The 12 practice songs are composed by the app itself (`src/pack`). There is no recorded music in this repository.
