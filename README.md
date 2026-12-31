# VIBE DJ

VIBE DJ teaches you to DJ on this laptop, from your first press of Play to a recorded 60-minute set. You start with five controls. Each level you pass puts the next ones on the desk, until you play on a full two-deck desk with loops, effects, stems and scratching.

You need wired earphones, a mouse and a keyboard. Bluetooth earphones play too late for beatmatching.

## Start

**Install it.** Open the `release` folder and double-click `VIBE DJ Setup 1.0.0.exe`. It installs for your Windows user without asking for an administrator, and puts VIBE DJ in the Start menu and on the desktop.

**Or run it without installing.** Double-click `VIBE DJ Portable 1.0.0.exe` in the same folder.

Windows may say that the publisher is unknown, because the file is not signed. Choose "More info", then "Run anyway".

On the first start the app composes its 12 practice songs. That happens once, and you can already press **Make some sound** and begin.

The map shows where you are. Every drill except the last one of level 10 has a **Watch me** button: a hand on the screen plays it, and then it is your turn. One star is with help, two stars open the next level, and three stars are for showing off.

## Use your own songs

You choose the songs. VIBE DJ teaches you what to do with them.

1. On the map, press **Add songs** (at the start, also **Use my own songs**). The same button is on the full desk and in Settings, Songs and stems.
2. Choose files or a whole folder, or drop them on the box that opens. A folder also becomes a list with the folder's name.
3. MP3, WAV, FLAC, M4A, AAC and OGG work. The app finds the tempo, the beats and the key by itself.

Your files stay where they are and are never changed. If you move one later, open the **Full desk**, click the song and press **Find file**. Songs downloaded inside Spotify, Apple Music, JioSaavn or another streaming app are locked, so no DJ program can open them.

**In the drills.** The drills play your songs. With 2 or more, the practice songs stay out. A drill needs a steady beat and about three minutes of music, or two when the song is fast. A song that does not fit is listed with the reason. A few drills still need a practice song and say why.

**Choose what a drill plays.** Before you press Start, load any song from the list on deck 1 or 2 with its **1** and **2** buttons, or pick one of your lists under **Songs from** on the drill card.

**Go back to the practice songs.** Settings, Songs and stems, **Learn with** switches between your songs and the practice songs.

**When a synced song sounds wrong.** Press **Beat off?** next to the artist on the deck. The song plays alone with a click on every beat. Tap along eight times, or move the click with the buttons until it sits on the drums, and press **Sounds right**. The app keeps it for good. Songs whose beat was hard to hear are marked "Beat unsure" in the list. For songs with a tempo that keeps moving, the full desk also has **Edit beatgrid**, and level 10 teaches it.

## Voice, drums, bass and melody (stems)

From level 8 you can take a song apart. This is already set up on this laptop: the graphics card needs well under a minute for each song, and the result is kept.

Settings, Songs and stems shows what is in use. If it says "Rough split", the separator is missing. Songs still come apart, only less cleanly. To install it:

1. Install `uv` from https://docs.astral.sh/uv/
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
| Sync slips on one song | Its beatgrid is off. Load it on the **Full desk** and press **Edit beatgrid** |
| A song cannot be loaded | The file moved, or it is locked by a streaming app. The message says which |
| A key does something unexpected | Settings, Keys shows every key, and **Put all keys back** undoes your changes |

VIBE DJ works without the internet and sends nothing anywhere.

## For whoever changes the code

You need Node 22.12 or newer (26 was used here). Then:

```
npm install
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
