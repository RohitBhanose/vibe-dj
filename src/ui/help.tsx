import { useState, type ReactNode } from 'react';
import { CommandList } from '@/desk/editors';
import { comboName, DECK_ACTIONS, keyMap, SHARED_ACTIONS } from '@/script/keys';
import { useApp, type HelpPage } from './app';

const PAGES: [HelpPage, string][] = [['words', 'Words'], ['desk', 'With the mouse'], ['keys', 'Keys'], ['commands', 'Commands'], ['moving', 'Where to go from here']];

type Entry = [term: string, meaning: string, own?: string];
/** The DJ word first, because that is what the player will meet everywhere else. Their own word stands beside it. */
const WORDS: { title: string; words: Entry[] }[] = [
  { title: 'Time', words: [
    ['Beat', 'One count. What your foot does.', 'matra'],
    ['The one', 'The first beat of a bar, also called the downbeat. New songs come in here.', 'sam'],
    ['Bar', 'Four beats in most songs. Dadra songs count six, rupak songs seven.', 'one round of the theka'],
    ['Phrase', 'Eight bars. Voices, drums and drops change where a phrase begins, so that is where you change songs.', 'the cycle coming home'],
    ['BPM', 'Beats per minute, the tempo as a number.', 'laya'],
    ['Beatgrid', 'The lines the app draws on every beat. Sync, loops and Quantize trust it. When two synced songs do not sound together, press Beat off? on the deck and tap along.'],
    ['Drift', 'The tempo moves because people played it. Common in older songs. Sync can slip there, so listen and nudge.'],
  ] },
  { title: 'The song', words: [
    ['Cue point', 'The place Cue goes back to. Put it on the first beat you want them to hear.'],
    ['Hot cue', 'A mark you can jump to at any moment. Eight for every song.'],
    ['Intro and outro', 'The start and the end with few parts in them. Made for blending.'],
    ['Drop', 'The moment everything comes back in.'],
    ['Breakdown', 'The part where the drums leave and the song breathes.'],
    ['Stems', 'The song in parts: vocal, drums, bass and instruments. The drums come apart once more, into the kick and the hi-hat with everything else above it.'],
    ['Acapella and Instrumental', 'Only the singer, or everything but the singer. Press again to bring the whole song back.'],
    ['Key', 'The scale a song is in, written as 8A or 5B. It is there for information. Your ear decides.', 'sur'],
  ] },
  { title: 'Two songs at once', words: [
    ['Beatmatching', 'Same tempo, and the kicks at the same moment.'],
    ['Nudge', 'A small push or pull while the song plays, to bring its beats in line. Also called pitch bend.'],
    ['PFL', 'Listen to a song before the room does. It works with the fader closed.'],
    ['Blend', 'Both songs play while one hands over to the other.'],
    ['Bass swap', 'The new bassline comes in at the moment the old one goes. Two at once turn to mud.'],
    ['Cut', 'From one song to the next in an instant, on the one.'],
    ['Echo out', 'Stop a song and let its last beat ring away under the next one.'],
    ['Tempo ride', 'Move the tempo slowly while a song plays, so that nobody notices.'],
    ['Mashup', 'The voice of one song over the music of another. Pairs on the map finds songs in a playlist whose tempo, key and feel suit each other.'],
  ] },
  { title: 'The sound', words: [
    ['Gain', 'How loud a song goes into the mixer. Set it before the room hears it, so the fader stays free.'],
    ['EQ', 'High, Mid and Low: three knobs that turn parts of the sound up, down or off.'],
    ['Filter', 'One knob. Left keeps the deep end, right keeps the bright end, the middle is off.'],
    ['Clipping', 'Louder than the output can go. The tops break off and it sounds harsh.'],
    ['Key lock', 'The tempo changes and the pitch stays.'],
    ['Quantize', 'Cues and loops snap to the nearest beat.'],
    ['Slip', 'The song keeps moving underneath a loop or a scratch, and comes back in the right place.'],
  ] },
];

const MOUSE: { title: string; rows: Entry[] }[] = [
  { title: 'Knobs and faders', rows: [
    ['Drag up or down', 'Turns a knob. Hold Shift for a finer hand.'],
    ['Click beside a fader cap', 'The fader jumps there. Drag the cap to move it smoothly.'],
    ['Wheel', 'One small step. With Shift a quarter of it.'],
    ['Double-click', 'Back to the usual place.'],
  ] },
  { title: 'Decks', rows: [
    ['Drag a song to a deck', 'Loads it. A double-click picks the free deck.'],
    ['Click the small waveform', 'Jumps to that place in the song.'],
    ['Drag the jog wheel', 'The rim nudges. With Vinyl on, the middle scratches.'],
    ['Wheel over the jog wheel', 'A gentle nudge.'],
    ['Hold Cue', 'Plays from the cue point until you let go. The room hears it when the fader is up.'],
  ] },
  { title: 'Pads', rows: [
    ['Click', 'Does what the pad says. Empty hot cue pads mark the spot.'],
    ['Shift and click, or right-click', 'Clears a hot cue or a saved loop. On your own pads it opens the command.'],
    ['Hold', 'Loop Roll, Slicer and the lower row of Stems+FX work while you hold.'],
  ] },
  { title: 'Songs', rows: [
    ['Click a column name', 'Sorts by it. Click again to turn the order round.'],
    ['Drag a song to a list', 'Adds it to the list. The song stays where it was.'],
  ] },
  { title: 'Your own songs', rows: [
    ['Add songs', 'On the map. At the start it also says Use my own songs. MP3, WAV, FLAC, M4A, AAC and OGG work. Your files stay where they are. Downloads from streaming apps are locked.'],
    ['Add a folder', 'You also get a list with the name of the folder.'],
    ['In the drills', 'The drills play your songs. With 2 or more, the practice songs stay out. A drill needs a steady beat and about three minutes of music, or two when the song is fast. A song that does not fit is listed with the reason.'],
    ['Choose what a drill plays', 'Before you press Start, load any song from the list with its 1 or 2 button, or pick one of your lists under Songs from on the drill card.'],
    ['Learn with', 'In Settings, under Songs and stems. It switches between your songs and the practice songs.'],
  ] },
];

export const GRAMMAR: Entry[] = [
  ['loop 4 & key_lock', 'Do both, in this order.'],
  ['deck 2 play', 'Say which deck. Without it the command goes to the deck its pad belongs to.'],
  ['loop 4 & wait 4bt & loop_exit', 'Wait four beats. Written as wait 500ms, it waits half a second.'],
  ['get_bpm > 120 ? loop 4 : loop 8', 'If the first part is true, do the second, or else the third.'],
  ["effect_active 'echo' on while_pressed", 'Only while you hold the pad or the key.'],
  ['set step 4 & beatjump get_var step', 'Remember a value and use it later.'],
];

/** Read from the published manual and command list in December 2026. */
export const MOVING: { title: string; rows: Entry[] }[] = [
  { title: 'Decks', rows: [
    ['Play, Cue, Sync', 'The same three buttons, on every layout. Play is called PLAY/PAUSE.'],
    ['Stop, Slip, Vinyl', 'On the Pro layout. The smaller layouts leave them out.'],
    ['Tempo slider and range', 'The same slider, and down is faster. The range is in the options menu of the deck, under Pitch Range.'],
    ['Key lock', 'Also in the deck options. In the settings it is called masterTempo.'],
    ['Loops', 'Click the number to loop, the arrows beside it halve and double. IN and OUT are on Essentials and Pro.'],
    ['Pad pages', 'Hot Cues, Stems, Stems+FX, Loop Roll, Slicer, Sampler, Beatjump, Saved Loops and Custom. The names are the ones you know.'],
    ['Your own pads', 'Right-click the name of the pad page and choose Edit. You write the same commands there.'],
    ['Echo, Reverb, Flanger, Cut', 'In the effect list of each deck, among many more. Echo Out is an effect there. Pro has more than one slot, so effects can be stacked.'],
  ] },
  { title: 'Mixer', rows: [
    ['High, Mid, Low', 'The same three knobs.'],
    ['Gain and Filter', 'On the mixer in Essentials and Pro. In Starter the filter sits with the effects.'],
    ['PFL', 'The same button, with a headphone volume beside it. The MIX knob there brings the room into your headphones as well.'],
    ['Crossfader curve', 'In the options menu beside the crossfader: Smooth, Full, Cut and Scratch. Full is what you get first.'],
    ['Split earphones', 'Settings, then Audio Setup. Choose Speaker + Headphone and Stereo to Mono Splitter. Then the room is in one ear and the next song in the other, as here.'],
    ['Limiter', 'Always on there. It hides clipping, so keep watching your levels.'],
    ['Microphone and Record', 'On the master panel. Choose the microphone in Audio Setup and the file type under Record in the settings.'],
  ] },
  { title: 'Songs', rows: [
    ['Add songs', 'Not needed. Open your music folder on the left side of the browser.'],
    ['Lists', 'Right-click My Lists and choose Add List.'],
    ['Filter folders', 'Add Filter in the same menu, with a rule such as bpm>120 and bpm<130.'],
    ['Your set list', 'The Sidelist, on the right of the browser, holds the songs you want next.'],
    ['Energy', 'There is no such field. Use the rating.'],
    ['Beatgrid', 'Right-click a song and open the BPM Editor. The fluid grid is for songs that drift.'],
    ['Sandbox', 'The same idea: try the next mix in your headphones while the room hears nothing of it.'],
  ] },
  { title: 'Stems', rows: [
    ['The parts', 'The same ones, on the Stems pads. Your kick and hi-hat are the drums split by height, so a little of one stays in the other.'],
    ['Acapella and Instrumental', 'On the Stems pads there. Here they are also on the deck, whatever the pads show.'],
  ] },
  { title: 'Keys, commands and controllers', rows: [
    ['Alt+1, Alt+Q and the rest', 'The keys you use here are the ones it starts with. You find them under Controllers in the settings.'],
    ['MIDI controllers', 'Most of them work as soon as you plug them in. The mapping under Controllers uses the same commands.'],
    ['Six commands from here', 'both_pitch, crossfader_cut, brake, echo_out, all_stems and other_playing do not exist there. All the others keep their names.'],
  ] },
];

function Entries({ of }: { of: Entry[] }): ReactNode {
  return <dl className="entries">{of.map(([term, meaning, own]) => <div key={term}><dt>{term}{own && <em>{own}</em>}</dt><dd>{meaning}</dd></div>)}</dl>;
}
const Groups = ({ of }: { of: { title: string; entries: Entry[] }[] }): ReactNode => <div className="groups">{of.map((g) => <section key={g.title}><h2>{g.title}</h2><Entries of={g.entries} /></section>)}</div>;

function Keys(): ReactNode {
  const app = useApp();
  const map = [...keyMap(app.settings.keys)];
  const cap = (script: string): ReactNode => { const combos = map.filter(([, s]) => s === script).map(([c]) => comboName(c)); return combos.length > 0 ? <kbd>{combos.join(', ')}</kbd> : <span className="quiet">No key</span>; };
  return (
    <>
      <p className="quiet">Keys work by their place on the keyboard, in any language. Letters without Alt type into the search box. <button type="button" className="plain" onClick={() => app.open({ name: 'settings', at: 'keys' })}>Change the keys</button></p>
      <div className="key-tables">
        <table>
          <thead><tr><th>Move</th><th>Deck 1</th><th>Deck 2</th></tr></thead>
          <tbody>{DECK_ACTIONS.map(([name, s]) => <tr key={s}><td>{name}</td><td>{cap(`deck 1 ${s}`)}</td><td>{cap(`deck 2 ${s}`)}</td></tr>)}</tbody>
        </table>
        <table>
          <thead><tr><th>The whole desk</th><th>Key</th></tr></thead>
          <tbody>
            {SHARED_ACTIONS.map(([name, s]) => <tr key={s}><td>{name}</td><td>{cap(s)}</td></tr>)}
            <tr><td>Search, lists, songs, one after the other</td><td><kbd>Tab</kbd></td></tr>
            <tr><td>Choose a song</td><td><kbd>Up, Down</kbd></td></tr>
            <tr><td>Clear a pad</td><td><kbd>Shift+Alt+pad key</kbd></td></tr>
            <tr><td>Move a knob or fader you have reached with Tab</td><td><kbd>Arrows</kbd></td></tr>
            <tr><td>Put it back</td><td><kbd>Delete</kbd></td></tr>
            <tr><td>Full screen on and off</td><td><kbd>F11</kbd></td></tr>
            <tr><td>Tap along in a tap drill</td><td><kbd>Space</kbd></td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

function Moving(): ReactNode {
  return (
    <>
      <h2 className="tab-title">Moving to VirtualDJ</h2>
      <p>The names, the keys and the commands you have learned here are the ones VirtualDJ uses. Choose its Pro layout first: it shows every control you know. This is where to look for each of them.</p>
      <Groups of={MOVING.map((g) => ({ title: g.title, entries: g.rows }))} />
      <p className="quiet">Your hot cues, beatgrids and lists stay in this app, so set them once more there. Nobody will tell you there how a mix went. You can hear it yourself by now. Written in December 2026. Menus move from time to time.</p>
    </>
  );
}

export function Help({ at = 'words' }: { at?: HelpPage }): ReactNode {
  const app = useApp();
  const [page, setPage] = useState<HelpPage>(at);
  return (
    <main className="page tabbed">
      <header className="page-head"><button type="button" className="plain" onClick={() => app.home()}>To the map</button><h1>Help</h1></header>
      <div className="tabbed-body">
        <nav className="side" aria-label="Help">{PAGES.map(([id, name]) => <button key={id} type="button" className={page === id ? 'on' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>{name}</button>)}</nav>
        <section className="tab" key={page} aria-label={PAGES.find(([id]) => id === page)![1]}>
          {page === 'words' ? <Groups of={WORDS.map((g) => ({ title: g.title, entries: g.words }))} />
            : page === 'desk' ? <Groups of={MOUSE.map((g) => ({ title: g.title, entries: g.rows }))} />
              : page === 'keys' ? <Keys />
                : page === 'commands' ? <><p className="quiet">Commands go on custom pads and on keys. Every pad and key in the app is made of them.</p><dl className="entries grammar">{GRAMMAR.map(([script, about]) => <div key={script}><dt><code>{script}</code></dt><dd>{about}</dd></div>)}</dl><CommandList /></>
                  : <Moving />}
        </section>
      </div>
    </main>
  );
}
