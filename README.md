# VIBE DJ

VIBE DJ is a Windows app that teaches you to DJ with your own songs, from your first press of Play to a recorded 60-minute set. You start with five controls. Each level you pass puts the next ones on the desk, until you play on a full two-deck desk with loops, effects, stems and scratching.

![The desk with two songs playing in time](docs/desk.webp)

- **12 levels and 4 gigs.** Every drill listens to what you do and tells you what went wrong: a beat late, both basses open, a gap.
- **Your songs, your choice.** The app teaches the handling and never tells you what to play.
- **Nothing leaves your computer.** No account, no internet, no tracking.
- **What you learn moves with you.** The desk works like the ones in VirtualDJ and other programs, and a page in the app shows where everything is there.

You need Windows 10 or 11 (64-bit), wired earphones, a mouse and a keyboard. Bluetooth earphones play too late for beatmatching. A MIDI controller works too, but you do not need one.

## Start

You need [Node.js](https://nodejs.org) 22.12 or newer. Download this project, open a terminal in its folder and run:

```
npm install
npm start
```

To get a normal Windows app out of it, run `npm run dist`. The `release` folder then holds `VIBE DJ Setup 1.0.0.exe`, which installs for your Windows user without asking for an administrator, and `VIBE DJ Portable 1.0.0.exe`, which runs without installing. Windows may say that the publisher is unknown, because the files are not signed. Choose "More info", then "Run anyway".

On the first start the app composes its 12 practice songs. That happens once, and you can already press **Make some sound** and begin.

The map shows where you are. Every drill except the last one of level 10 has a **Watch me** button: a hand on the screen plays it, and then it is your turn. One star is with help, two stars open the next level, and three stars are for showing off.

## Use your own songs

You choose the songs. VIBE DJ teaches you what to do with them.

1. On the map, press **Add songs** (at the start, also **Use my own songs**). The same button is on the full desk and in Settings, Songs and stems.
2. Choose files or a whole folder, or drop them on the box that opens. A folder also becomes a list with the folder's name.
3. Or press **Add the new songs in my Music folder**, which is there when that folder holds songs the app does not have yet.
4. MP3, WAV, FLAC, M4A, AAC and OGG work. The app finds the tempo, the beats and the key by itself.

Your files stay where they are and are never changed. If you move one, the app looks for it next to your other songs and in Music, Downloads and Desktop, and finds it by itself. If it is somewhere else, open the **Full desk**, click the song and press **Find file**. Songs downloaded inside Spotify, Apple Music, JioSaavn or another streaming app are locked, so no DJ program can open them.

**In the drills.** The drills play your songs. With 2 or more, the practice songs stay out. A drill needs a steady beat and about three minutes of music, or two when the song is fast. A song that does not fit is listed with the reason. A few drills still need a practice song and say why.

**Choose what a drill plays.** Before you press Start, load any song from the list on deck 1 or 2 with its **1** and **2** buttons, or pick one of your lists under **Songs from** on the drill card.

**Go back to the practice songs.** Settings, Songs and stems, **Learn with** switches between your songs and the practice songs.

**When a synced song sounds wrong.** Press **Beat off?** next to the artist on the deck. The song plays alone with a click on every beat. Tap along eight times, or move the click with the buttons until it sits on the drums, and press **Sounds right**. The app keeps it for good. Songs whose beat was hard to hear are marked "Beat unsure" in the list. For songs with a tempo that keeps moving, the full desk also has **Edit beatgrid**, and level 10 teaches it.

## Voice, drums, bass and melody (stems)

From level 8 you can take a song apart. Without any setup the app makes a rough split. For clean parts, install the separator. With an NVIDIA graphics card it needs under a minute for each song, and without one it takes much longer. The result is kept.

Settings, Songs and stems shows what is in use. To install the separator:

1. Install Python 3.13, and `uv` from https://docs.astral.sh/uv/
2. Open a terminal in this folder and run `npm run stems:setup`. It downloads about 6 GB into the `python` folder.
3. Start VIBE DJ again.

The separator lives in this project folder, so keep the folder where it is. After moving it, run `npm run dist` and install again.

## Back up

Settings, Progress and backup, **Save a backup** writes one file with your progress, settings, lists, cues and beatgrids. **Restore** brings it back.

Songs and recordings are files of their own and are not in the backup. Copy them like any other file. **Open the folder** shows where the recordings are.

The app also keeps copies by itself and uses the newest one if its database is ever damaged.

## Start again from the beginning

Settings, Progress and backup, **Reset progress** takes stars, gigs and skill bars back to the first evening. Songs, lists, cues, recordings and settings stay, and a full copy goes into the backup folder first.

To jump ahead instead, switch on **Open every level** on the same page.

## When something is wrong

| What you notice | What to do |
| --- | --- |
| No sound | Settings, Sound: choose your earphones and press **Try it** |
| One ear is silent | That is Split. The left ear hears the room, the right ear hears what you preview with PFL. Settings, Sound, **Speakers** puts the room in both ears |
| Tap drills say you are always late | Settings, Sound, **Tune it**. It takes ten seconds |
| Synced songs do not sound together | The app misheard the beat of one of them. Press **Beat off?** on its deck and tap along |
| A song cannot be loaded | The file moved, or it is locked by a streaming app. The message says which |
| A key does something unexpected | Settings, Keys shows every key, and **Put all keys back** undoes your changes |

VIBE DJ works without the internet and sends nothing anywhere.

## For whoever changes the code

```
npm start               build and open the app
npm run dev             the same, and it reloads while you edit
npm run verify          every check, ending in VERIFY: ALL PASS
npm run endurance       30 minutes of mixing by itself, watching memory and dropouts
npm run busy            a minute of music while every thread of the processor is kept busy
npm run dist            the installer and the portable app in release/
```

`npm run verify` also starts the installed and the portable app, so run `npm run dist` after a change and before it.

- [DECISIONS.md](DECISIONS.md) says why things are the way they are.
- [PROGRESS.md](PROGRESS.md) says what is done, and [ACCEPTANCE.md](ACCEPTANCE.md) shows the evidence.

Found a song whose beat it gets wrong? Open an issue with the name of the song, its real BPM and what the app shows. Please do not attach the song.

## Licence

Copyright (c) 2026 Rohit Bhanose. VIBE DJ is open source under the [GNU Affero General Public License 3.0](LICENSE). You may use, study, change and share it. If you pass on a version of it, changed or not, or let others use a changed version over a network, you must give them its full source code under the same licence.

[THIRD_PARTY.md](THIRD_PARTY.md) lists the software it is built with. It has no connection with VirtualDJ or its maker.
