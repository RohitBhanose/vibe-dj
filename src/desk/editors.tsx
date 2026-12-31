import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { actionName, comboName, DECK_ACTIONS, keyMap, ownKeyFor, SHARED_ACTIONS } from '@/script/keys';
import { Scripts } from '@/script/scripts';
import { VERBS } from '@/script/verbs';
import type { BeatsPerBar } from '@/shared/types';
import { useApp, useDesk, useLibrary } from '@/ui/app';
import { MidiPanel } from '@/ui/midi-panel';
import { FIX } from '@/shared/tuning';
import { GEAR_NAMES } from './gear';
import { orderOf, PART_NAMES, PARTS } from './plan';
import { Press } from './widgets';

/** The editors that take the place of the track list. */
export function EditorPanel(): ReactNode {
  const desk = useDesk();
  switch (desk.panel) {
    case 'beat': return <BeatPanel />;
    case 'grid': return <GridPanel />;
    case 'pad': return <PadPanel />;
    case 'keys': return <section className="editor" aria-label="Your keys"><header><h2>Your keys</h2><Press id="keys-open" lit={false}>Done</Press></header><KeyEditor /></section>;
    case 'midi': return <section className="editor" aria-label="MIDI controller"><header><h2>MIDI controller</h2><Press id="midi-open" lit={false}>Done</Press></header><MidiPanel /></section>;
    default: return null;
  }
}

/** "Beat off?": the song plays alone, the player taps along, and the click tells whether it fits now. */
function BeatPanel(): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const { fix } = desk;
  // Space taps along wherever the focus is. A drill that also listens for it gets it back afterwards.
  useEffect(() => {
    const before = app.onTap;
    app.onTap = () => { desk.fix?.tap(); desk.changed(); };
    // The drill stood still meanwhile, and the song it plays has another beat now.
    return () => { app.onTap = before; if (app.lessons.standing) void app.lessons.start(); };
  }, [app, desk]);
  if (!fix?.grid) return null;
  const drill = app.lessons.standing;
  const left = FIX.taps - fix.taps.length;
  const say = fix.state === 'tapping' ? (left > 1 ? `Keep going, ${left} more.` : 'One more.')
    : fix.state === 'looking' ? 'Looking for the exact beat near your taps.'
      : fix.state === 'found' ? 'Found it. Does the click fall on the beat now?'
        : fix.state === 'by taps' ? 'The beat is hard to hear in this song, so the click now follows your taps.'
          : 'You hear a click on every beat, and a higher one on beat 1. Does it fit the song?';
  return (
    <section className="editor beat-fix" aria-label="Put the beat right">
      <header>
        <h2>{fix.title}</h2>
        {fix.changed && <Press id="beat-undo">Back to how it was</Press>}
        <Press id="beat-play" lit={false}>{desk.engine.decks[fix.deck].playing ? 'Pause' : 'Play'}</Press>
        <Press id="beat-done" lit className="beat-done">{drill ? 'Sounds right, start the drill again' : 'Sounds right'}</Press>
      </header>
      <div className="beat-body">
        <p className="beat-say" role="status">{say}</p>
        <div className="beat-main">
          <Press id="beat-tap" className="beat-tap">{fix.state === 'looking' ? 'One moment' : 'Tap on every beat'}<small>or the space bar, {FIX.taps} times</small></Press>
          <ul>
            <li><Press id="beat-one">This is beat 1</Press><span>The beat fits, but the high click comes at the wrong moment. Press this on the one.</span></li>
            <li><Press id="beat-half">Move it half a beat</Press><span>The click falls between the beats.</span></li>
            <li><Press id="beat-slower">Half as many</Press><Press id="beat-faster">Twice as many</Press><span>Too many clicks, or too few.</span></li>
          </ul>
        </div>
      </div>
    </section>
  );
}

function GridPanel(): ReactNode {
  const desk = useDesk();
  const editor = desk.grid;
  if (!editor) return null;
  const { grid } = editor;
  const taps = editor.taps.length;
  const { track } = desk.engine.decks[editor.deck];
  return (
    <section className="editor" aria-label="Beatgrid editor">
      <header><h2>Beatgrid of {track?.title ?? `deck ${editor.deck + 1}`}</h2><Press id="grid-close">Done</Press></header>
      {!track || !grid ? <p className="quiet">Load a song on deck {editor.deck + 1} first.</p> : (
        <div className="grid-body"><div className="grid-tools">
          <fieldset><legend>Tempo</legend>
            <label className="bpm-field">BPM<input key={grid.bpm} type="number" step="0.01" min="40" max="240" defaultValue={grid.bpm.toFixed(2)} data-control="grid-bpm" onKeyDown={(e) => { if (e.code === 'Enter') { editor.setBpm(Number(e.currentTarget.value)); desk.changed(); } }} onBlur={(e) => { if (Math.abs(Number(e.target.value) - grid.bpm) > 0.004) { editor.setBpm(Number(e.target.value)); desk.changed(); } }} /></label>
            <Press id="grid-halve">Halve</Press><Press id="grid-double">Double</Press>
            <Press id="grid-tap">{taps > 0 && taps < 4 ? `Tap ${4 - taps} more` : 'Tap tempo'}</Press>
          </fieldset>
          <fieldset><legend>The one, the sam</legend>
            <Press id="grid-one">Beat 1 is here</Press>
            <Press id="grid-back5">−5 ms</Press><Press id="grid-back1">−1 ms</Press><Press id="grid-forward1">+1 ms</Press><Press id="grid-forward5">+5 ms</Press>
          </fieldset>
          <fieldset><legend>Beats in a bar</legend>
            <span className="choice">{([3, 4, 6, 7] as BeatsPerBar[]).map((n) => <button key={n} type="button" aria-pressed={grid.beatsPerBar === n} className={grid.beatsPerBar === n ? 'on' : ''} onClick={() => { editor.setBeats(n); desk.changed(); }}>{n}</button>)}</span>
          </fieldset>
          <fieldset><legend>Tempo that moves</legend>
            <Press id="grid-anchor">Pin this beat</Press>
            {grid.anchors.length > 1 && <Press id="grid-clear">Remove {grid.anchors.length - 1} {grid.anchors.length === 2 ? 'pin' : 'pins'}</Press>}
          </fieldset>
          <fieldset><legend>Check</legend>
            <Press id="grid-click">{editor.metronome ? 'Stop the click' : 'Click over the song'}</Press>
            <Press id="grid-checked">{track.gridChecked ? 'Checked' : 'Mark as checked'}</Press>
          </fieldset>
        </div>
        <p className="quiet">Play from a clean kick with the click on. When both sound like one hit, the grid is right. To set the one, pause exactly on the first beat of a bar. To pin a beat that has drifted, pause on it: the tempo in between bends to fit.</p></div>
      )}
    </section>
  );
}

/** Every command there is, with what it does. Clicking one writes its example. */
export function CommandList({ onPick }: { onPick?: (example: string) => void }): ReactNode {
  const [find, setFind] = useState('');
  const verbs = useMemo(() => Object.entries(VERBS).filter(([name, v]) => `${name} ${v.about}`.toLowerCase().includes(find.trim().toLowerCase())), [find]);
  return (
    <div className="commands">
      <input type="search" aria-label="Search commands" placeholder="Search commands, such as echo" value={find} onChange={(e) => setFind(e.target.value)} />
      <ul>
        {verbs.map(([name, v]) => (
          <li key={name}>{onPick ? <button type="button" title={v.gear ? GEAR_NAMES[v.gear] : undefined} onClick={() => onPick(v.example)}><code>{v.example}</code><span>{v.about}{v.own && ' Only this app has it.'}</span></button> : <div><code>{v.example}</code><span>{v.about}{v.own && ' Only this app has it.'}</span></div>}</li>
        ))}
        {verbs.length === 0 && <li className="quiet">No command does that. Try a shorter word.</li>}
      </ul>
    </div>
  );
}

function PadPanel(): ReactNode {
  const desk = useDesk();
  const { draft } = desk;
  if (!draft) return null;
  const filled = Boolean(desk.settings.customPads[draft.index]?.script);
  // While the player types, only praise. Complaints wait until they save.
  const fine = draft.script.trim() !== '' && Scripts.check(draft.script) === null;
  return (
    <section className="editor pad-editor" aria-label="Custom pad">
      <header><h2>Custom pad {draft.index + 1}</h2><div className="row">{filled && <Press id="pad-empty">Empty this pad</Press>}<Press id="pad-close">Cancel</Press><Press id="pad-save" lit>Save</Press></div></header>
      <div className="pad-write">
        <form onSubmit={(e) => { e.preventDefault(); desk.savePad(); }}>
          <label>Name<input data-control="pad-label" value={draft.label} maxLength={18} placeholder="What the pad says" onChange={(e) => desk.write({ label: e.target.value })} /></label>
          <label>Command<textarea data-control="pad-script" autoFocus rows={2} spellCheck={false} value={draft.script} placeholder="loop 4 & effect_active 'echo' on" onChange={(e) => desk.write({ script: e.target.value })} onKeyDown={(e) => { if (e.code === 'Enter' && !e.shiftKey) { e.preventDefault(); desk.savePad(); } }} /></label>
          <p className={draft.problem ? 'error' : 'quiet'} role="status">{draft.problem ?? (fine ? 'That works. Save it and try the pad.' : 'Join commands with &. Write "deck 1", "deck 2" or "deck other" in front to choose a deck. Write "while_pressed" behind to undo it when you let go. "wait 4bt" waits four beats.')}</p>
        </form>
        <CommandList onPick={(example) => desk.write({ script: draft.script.trim() ? `${draft.script.trim()} & ${example}` : example })} />
      </div>
    </section>
  );
}

function KeyButton({ script }: { script: string }): ReactNode {
  const desk = useDesk();
  const { keys } = desk.settings;
  const combos = [...keyMap(keys)].filter(([, s]) => s === script).map(([c]) => comboName(c));
  const own = ownKeyFor(keys, script) !== null;
  const waiting = desk.learning === script;
  return <button type="button" className={`keycap ${waiting ? 'waiting' : ''} ${own ? 'own' : ''}`} data-control={`key ${script}`} aria-label={`${actionName(script)}: ${combos.join(' and ') || 'no key'}`} onClick={() => desk.learn(waiting ? null : script)}>{waiting ? 'Press a key' : combos.join(', ') || 'No key'}</button>;
}

export function KeyEditor(): ReactNode {
  const desk = useDesk();
  const { keys } = desk.settings;
  const [writing, setWriting] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const standard = new Set([...SHARED_ACTIONS.map(([, s]) => s), ...DECK_ACTIONS.flatMap(([, s]) => [`deck 1 ${s}`, `deck 2 ${s}`])]);
  const mine = [...new Set(Object.values(keys).filter((s) => s && !standard.has(s)))];
  const { learning } = desk;
  const pending = learning !== null && !standard.has(learning) && !mine.includes(learning) ? learning : null;
  const moved = Object.keys(keys).length > 0;
  const add = (): void => { const text = writing?.trim() ?? ''; const wrong = text ? Scripts.check(text) : 'Write a command first, for example: deck 1 loop 8'; setProblem(wrong); if (!wrong) { desk.learn(text); setWriting(null); } };
  return (
    <div className="keys">
      <p className={learning ? 'asking' : 'quiet'} role="status">
        {learning ? <>Press the key for {actionName(learning)}. Escape cancels. <button type="button" className="plain" onClick={() => desk.dropKey(learning)}>No key</button><button type="button" className="plain" onClick={() => desk.resetKey(learning)}>The usual key</button></> : 'Click a key, then press the one you want in its place.'}
      </p>
      <div className="key-tables">
        <table>
          <thead><tr><th>Move</th><th>Deck 1</th><th>Deck 2</th></tr></thead>
          <tbody>{DECK_ACTIONS.map(([name, s]) => <tr key={s}><td>{name}</td><td><KeyButton script={`deck 1 ${s}`} /></td><td><KeyButton script={`deck 2 ${s}`} /></td></tr>)}</tbody>
        </table>
        <div>
          <table>
            <thead><tr><th>Both decks</th><th>Key</th></tr></thead>
            <tbody>{SHARED_ACTIONS.map(([name, s]) => <tr key={s}><td>{name}</td><td><KeyButton script={s} /></td></tr>)}</tbody>
          </table>
          <table>
            <thead><tr><th>Your own commands</th><th>Key</th></tr></thead>
            <tbody>
              {[...mine, ...(pending ? [pending] : [])].map((s) => <tr key={s}><td><code>{s}</code></td><td><KeyButton script={s} /></td></tr>)}
              <tr><td colSpan={2}>
                {writing === null ? <button type="button" className="soft" data-control="key-add" onClick={() => { setWriting(''); setProblem(null); }}>New shortcut</button> : (
                  <form className="key-new" onSubmit={(e) => { e.preventDefault(); add(); }}>
                    <input autoFocus aria-label="Command for the new shortcut" data-control="key-script" spellCheck={false} placeholder="deck 1 loop 8" value={writing} onChange={(e) => { setWriting(e.target.value); setProblem(null); }} onKeyDown={(e) => { if (e.code === 'Escape') setWriting(null); }} />
                    <button type="submit" className="soft">Choose its key</button>
                    {problem && <p className="error">{problem}</p>}
                  </form>
                )}
              </td></tr>
            </tbody>
          </table>
          {moved && <button type="button" className="plain" onClick={() => desk.change({ keys: {} })}>Put all keys back</button>}
        </div>
      </div>
    </div>
  );
}

/** The plan of a night, beside the songs. */
export function PlanPanel(): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const library = useLibrary();
  const { plan } = desk.settings;
  const order = orderOf(plan);
  const now = app.judge.current === null ? null : desk.engine.decks[app.judge.current].track?.id ?? null;
  const at = now === null ? -1 : order.indexOf(now);
  return (
    <aside className="details night" aria-label="Plan" data-control="plan">
      {PARTS.map((part) => (
        <section
          key={part} onDragOver={(e) => { if (e.dataTransfer.types.includes('text/track')) e.preventDefault(); }}
          onDrop={(e) => { const id = e.dataTransfer.getData('text/track'); if (id) { e.preventDefault(); desk.planAdd(part, id); } }}
        >
          <header><h3 title={PART_NAMES[part].about}>{PART_NAMES[part].name}</h3><Press id={`plan-${part}`} className="small">Add</Press></header>
          {plan[part].length === 0 && <p className="quiet">{PART_NAMES[part].about}</p>}
          <ol>
            {plan[part].map((id) => {
              const song = library.get(id);
              const place = order.indexOf(id);
              return (
                <li key={id} className={`${place === at ? 'now' : place < at ? 'past' : ''} ${desk.browser.selected === id ? 'on' : ''}`}>
                  <button type="button" title="Select this song" onClick={() => desk.browse({ selected: id, list: null, search: '' })}>{song?.title ?? 'A song that is gone'}{song?.energy ? <em>{song.energy}</em> : null}</button>
                  <button type="button" aria-label={`${song?.title ?? 'Song'} earlier`} disabled={place === 0} onClick={() => desk.planMove(id, -1)}>↑</button>
                  <button type="button" aria-label={`${song?.title ?? 'Song'} later`} disabled={place === order.length - 1} onClick={() => desk.planMove(id, 1)}>↓</button>
                  <button type="button" aria-label={`Take ${song?.title ?? 'the song'} out of the plan`} onClick={() => desk.planDrop(id)}>×</button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </aside>
  );
}
