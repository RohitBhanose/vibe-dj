# VIBE DJ

**Learn to DJ with your own songs, from your first press of Play to a recorded 60-minute set.**

[![Licence: AGPL 3.0](https://img.shields.io/badge/licence-AGPL--3.0-f2cf6b)](LICENSE)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-6db9ea)
![Lessons and desk work offline](https://img.shields.io/badge/lessons_and_desk-work_offline-f28268)

VIBE DJ is a free Windows app with a full two-deck DJ desk inside. You start with five controls. Each level you pass puts the next ones on the desk, until you play with loops, effects, stems and scratching.

![The full desk with two songs playing in time](docs/desk.webp)

- **It listens to what you do.** After each try it tells you what went wrong: a beat late, both basses open, a gap.
- **Your songs, your choice.** The lessons teach the handling and never judge what you play. 12 practice songs are included.
- **Ideas when you want them.** Paste a playlist and see which of its songs go together, for a mix or a mashup.
- **What you learn moves with you.** The desk works like the ones in VirtualDJ and other programs, and a page in the app shows where everything is there.
- **Your data stays yours.** No account, no tracking, nothing collected and nothing sold. [What goes online, and when](#your-data).

[Install](#install) · [What you learn](#what-you-learn) · [Your own songs](#use-your-own-songs) · [Pairs](#find-songs-that-go-together) · [Stems](#acapella-instrumental-and-the-other-parts-stems) · [Your data](#your-data) · [Problems](#when-something-is-wrong) · [Development](#development)

## Install

You need:

- Windows 10 or 11 (64-bit)
- wired earphones, because Bluetooth ones play too late for beatmatching
- a mouse and a keyboard
- [Node.js](https://nodejs.org) 22.12 or newer, to build the app

There is no ready-made download yet. Get the code with [Git](https://git-scm.com), or with **Code**, **Download ZIP** on GitHub, and start it:

```
git clone https://github.com/RohitBhanose/vibe-dj.git
cd vibe-dj
npm install
npm start
```

On the first start the app composes its 12 practice songs. That happens once, and you can already press **Make some sound** and begin.

**To get a normal Windows app,** run `npm run dist`. The `release` folder then holds two files:

- `VIBE DJ Setup 1.1.0.exe` installs for your Windows user, without asking for an administrator.
- `VIBE DJ Portable 1.1.0.exe` runs without installing.

Windows may say that the publisher is unknown, because the files are not signed. Choose "More info", then "Run anyway".

## What you learn

There are 12 levels with 49 short drills. Each of the four stages ends with a gig: a set you play from start to finish while the app records it.

| Stage | Levels | Gig |
| --- | --- | --- |
| **Bedroom** | 1 First sound<br>2 Count the beat<br>3 First blend | 10 minutes |
| **House party** | 4 Own the mixer<br>5 Ears only: beatmatching without Sync<br>6 Loops and cues | 15 minutes, without Sync |
| **Club** | 7 Transitions: six ways out of a song<br>8 Stems and pads<br>9 Scratch | 30 minutes |
| **Headliner** | 10 Library prep<br>11 Make it yours: your own pads and keys<br>12 Set and saves | 60 minutes, with surprise faults |

**Watch it, then do it.** Every drill except the last one of level 10 has a **Watch me** button: a hand on the screen plays it, and then it is your turn. One star is with help, two stars open the next level, and three stars are for showing off.

![A hand on the screen shows how to swap the bass between two songs](docs/watch-me.webp)

**Hear it again.** After a gig you see every mix on a timeline, with its points and the reason for them. Click one to listen to it. You can save the recording as WAV or MP3.

![The timeline of a finished gig, with points and a comment for each mix](docs/replay.webp)

Already know the basics? Switch on **Open every level** in Settings, Progress and backup, or go straight to the **Full desk**.

## Use your own songs

1. On the map, press **Add songs** (at the start, also **Use my own songs**). The same button is on the full desk and in Settings, Songs and stems.
2. Choose files or a whole folder, or drop them on the box that opens. A folder also becomes a list with the folder's name.
3. Or press **Add the new songs in my Music folder**, which is there when that folder holds songs the app does not have yet.

MP3, WAV, FLAC, M4A, AAC and OGG work. The app finds the tempo, the beats and the key by itself. Songs downloaded inside Spotify, Apple Music, JioSaavn or another streaming app are locked, so no DJ program can open them.

**Your files stay where they are and are never changed.** If you move one, the app looks for it next to your other songs and in Music, Downloads and Desktop. If it is somewhere else, open the **Full desk**, click the song and press **Find file**.

**In the drills.** With 2 or more songs of yours, the practice songs stay out. A drill needs a steady beat and about three minutes of music, or two when the song is fast. A song that does not fit is listed with the reason. A few drills still need a practice song and say why.

**Choose what a drill plays.** Before you press Start, load any song from the list on deck 1 or 2 with its **1** and **2** buttons, or pick one of your lists under **Songs from** on the drill card.

**Go back to the practice songs.** Settings, Songs and stems, **Learn with** switches between your songs and the practice songs.

### When a synced song sounds wrong

Press **Beat off?** next to the artist on the deck. The song plays alone with a click on every beat. Tap along eight times, or move the click with the buttons until it sits on the drums, and press **Sounds right**. The app keeps it for good.

Songs whose beat was hard to hear are marked "Beat unsure" in the list. For songs with a tempo that keeps moving, the full desk also has **Edit beatgrid**, and level 10 teaches it.

## Find songs that go together

Press **Pairs** on the map, put in a playlist and press **Find pairs**. The app compares tempo, key, genre and mood, and shows which songs go together **to mix** or **for a mashup** (the voice of one over the music of the other), with the reasons. Two songs of the same tempo are not enough: a raga is never put beside a hip-hop song.

| From | What to put in |
| --- | --- |
| **Spotify** | The link of a public playlist: Share, Copy link to playlist. Spotify shows other programs the first 100 songs. For the rest, copy the songs in Spotify for Windows (click one, Ctrl+A, Ctrl+C) and paste them |
| **Apple Music** | The link of a shared playlist |
| **YouTube, YouTube Music** | The link of a public or unlisted playlist. YouTube wants a free key the first time, and the page shows how to get it |
| **Anything else** | The songs, one to a line, such as `Kesariya - Arijit Singh`, or a CSV file |
| **VIBE DJ** | All your songs, or one of your lists |

**Try it** puts a pair on the full desk with Sync on. That needs both songs as files, because no DJ program can play from a playlist link.

**These are suggestions.** Rare and less popular songs, and remixes, live or other versions of a song, may be matched wrongly or left out, because little is known about them. Songs that came out in the last months are often missing: of 80 well-known songs from the 2000s the services knew 79, of 50 new Hindi releases only 5 at once. "About 94 BPM" is what a song service says. Without "about", the app has measured your own file. A long playlist of rare songs takes some minutes, and the first pairs are there long before.

## Acapella, Instrumental and the other parts (stems)

On the full desk, and in the drills from level 8, each deck has two buttons: **Acapella** leaves only the singer, and **Instrumental** takes only the singer out. Press again to bring the whole song back. The **Stems** pads take out single parts: vocal, drums, bass, instruments (Instru), the kick or the hi-hat.

The first time, the app has to take the song apart. Press Acapella or Instrumental and it starts by itself. The song plays on meanwhile, and the desk tells you when the parts are ready. The result is kept.

Kick and hi-hat are the drums split by height: the low drum, and everything above it. A snare counts as hi-hat, and the click of a kick stays with it too.

### Install the separator for clean parts

Without any setup the app makes a rough split. The separator makes clean parts. With an NVIDIA graphics card it needs under a minute for each song, and without one it takes much longer.

1. Install Python 3.13 and [uv](https://docs.astral.sh/uv/).
2. Open a terminal in this folder and run `npm run stems:setup`. It downloads about 6 GB into the `python` folder.
3. Start VIBE DJ again. Settings, Songs and stems shows what is in use.

The separator lives in this project folder, so keep the folder where it is. After moving it, run `npm run dist` and install again.

## Back up or start again

**Save a backup** in Settings, Progress and backup writes one file with your progress, settings, lists, cues and beatgrids. **Restore** brings it back. The app also keeps copies by itself and uses the newest one if its database is ever damaged.

Songs and recordings are files of their own and are not in the backup. Copy them like any other file. **Open the folder** shows where the recordings are.

**Reset progress** on the same page takes stars, gigs and skill bars back to the first evening. Songs, lists, cues, recordings and settings stay, and a full copy goes into the backup folder first.

## Your data

Your songs, lists, recordings, progress and settings are on your computer and are never sent anywhere. There is no account, nobody counts what you do, and nothing is collected or sold. The lessons and the desk work without the internet.

One thing goes online, and only when you start a search in **Pairs** (with Find pairs, a list file or your own songs): the link of the playlist, or the titles and artists of the songs you want compared. They go to Spotify (its playlists), Apple (playlists, genres), [MusicBrainz](https://musicbrainz.org) (the codes of recordings), [ReccoBeats](https://reccobeats.com) (tempo, key and mood) and, for YouTube links, to Google with your own key. As with every website, these services see your internet address. What they answer is kept on your computer, so the same song is not asked for twice.

## When something is wrong

| What you notice | What to do |
| --- | --- |
| No sound | Settings, Sound: choose your earphones and press **Try it** |
| One ear is silent | That is Split. The left ear hears the room, the right ear hears what you preview with PFL. Settings, Sound, **Speakers** puts the room in both ears |
| Tap drills say you are always late | Settings, Sound, **Tune it**. It takes ten seconds |
| Synced songs do not sound together | The app misheard the beat of one of them. Press **Beat off?** on its deck and tap along |
| A song cannot be loaded | The file moved, or it is locked by a streaming app. The message says which |
| A key does something unexpected | Settings, Keys shows every key, and **Put all keys back** undoes your changes |

Two limits to know about:

- MIDI controllers are supported, but so far tested only with a simulated one. If yours does not work, please open an issue with its name.
- One long test run lost a third of a second of sound while Windows was installing updates. The cause is not known yet.

**Found a song whose beat it gets wrong?** [Open an issue](https://github.com/RohitBhanose/vibe-dj/issues) with the name of the song, its real BPM and what the app shows. Please do not attach the song.

## Development

VIBE DJ is written in TypeScript with Electron and React. Each deck runs in its own AudioWorklet, the library is an SQLite database, and [Demucs](https://github.com/adefossez/demucs) separates the stems.

| Command | What it does |
| --- | --- |
| `npm start` | builds and opens the app |
| `npm run dev` | the same, and it reloads while you edit |
| `npm run typecheck`, `npm run lint` | the quick checks |
| `npm run test:unit` | the tests of the logic. Also `test:analysis`, `test:bots`, `test:audio` and `test:e2e` |
| `npm run dist` | the installer and the portable app in `release/` |
| `npm run verify` | every check, ending in `VERIFY: ALL PASS`. It also starts the installed and the portable app, so run `npm run dist` first |
| `npm run endurance` | 30 minutes of mixing by itself, watching memory and dropouts |
| `npm run busy` | a minute of music while every thread of the processor is kept busy |

| Folder | What is in it |
| --- | --- |
| `src/audio`, `src/analysis` | the decks, mixer and effects; tempo, beats, key and loudness |
| `src/desk`, `src/ui` | the desk; the map, results, settings and help |
| `src/lessons`, `src/judge` | the drills and gigs; scoring and the coach |
| `src/pack` | the practice songs, composed in code |
| `src/pairs` | which songs of a playlist go together |
| `src/script` | commands, keys and pads |
| `src/main`, `src/preload` | the window, files, database, stems and recording |
| `python` | the stem separator |
| `tests` | unit, analysis, audio, bots that play the drills, and the real app |

[DECISIONS.md](DECISIONS.md) says why things are the way they are. [PROGRESS.md](PROGRESS.md) says what is done and what is still open.

## Licence

Copyright (c) 2026 Rohit Bhanose. VIBE DJ is open source under the [GNU Affero General Public License 3.0](LICENSE). You may use, study, change and share it. If you pass on a version of it, changed or not, or let others use a changed version over a network, you must give them its full source code under the same licence.

[THIRD_PARTY.md](THIRD_PARTY.md) lists the software it is built with. VIBE DJ has no connection with VirtualDJ or its maker.
