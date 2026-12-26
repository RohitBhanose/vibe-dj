import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { BeatsPerBar } from '@/shared/types';
import { useApp, useDesk } from '@/ui/app';
import { listen } from '@/ui/keyboard';
import { TrackBrowser } from './browser';
import { DeckPanel } from './deck';
import { RhythmPainter } from './draw';
import { fit, useFrame } from './frame';
import { Meter, Mixer } from './mixer';
import { Live, On, Press } from './widgets';

function Rhythm(): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef(new RhythmPainter());
  useFrame(() => {
    if (!canvas.current) return;
    const { ctx, width, height, ratio } = fit(canvas.current);
    painter.current.paint(ctx, width, height, ratio, app.engine, app.waves);
  });
  if (desk.hidden.has('waves')) return <div className="rhythm away" data-control="waves"><p>The waveforms are put away for this one. Listen.</p></div>;
  return <canvas ref={canvas} className="rhythm" data-control="waves" aria-label="Waveforms of both decks" role="img" />;
}

/** The last thing the desk had to say. It leaves by itself. */
export function Notice(): ReactNode {
  const desk = useDesk();
  const [gone, setGone] = useState<object | null>(null);
  const { notice } = desk;
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setGone(notice), 3500 + notice.text.length * 45);
    return () => clearTimeout(timer);
  }, [notice]);
  return <p className={`notice ${notice && notice !== gone ? notice.tone : 'gone'}`} role="status" aria-live="polite">{notice && notice !== gone ? notice.text : ''}</p>;
}

const clock = (): string => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function TopStrip({ name, onLeave, children }: { name: string; onLeave: (() => void) | null; children?: ReactNode }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  return (
    <header className="strip">
      {onLeave && <button type="button" className="plain leave" onClick={onLeave}>Leave</button>}
      <h1>{name}</h1>
      <div className="strip-middle">{children ?? <Notice />}</div>
      <div className="strip-tools">
        <On gear="sandbox"><Press id="sandbox">Sandbox</Press></On>
        <On gear="mic"><Press id="mic">Microphone</Press></On>
        <On gear="record"><Press id="record" className="record">{desk.recording ? <Live read={() => { const t = app.recorder.startedAt; const s = t === null ? 0 : Math.max(0, app.engine.now() - t); return `Recording ${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; }} /> : 'Record'}</Press></On>
        <On gear="master"><Meter channel={2} across /></On>
        <Live className="clock" label="Time of day" read={clock} />
      </div>
    </header>
  );
}

export function GridPanel(): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const [taps, setTaps] = useState(0);
  const editor = app.grid;
  if (!editor) return null;
  const { grid } = editor;
  const { track } = desk.engine.decks[editor.deck];
  const act = (run: () => void) => (): void => { run(); app.changed(); };
  const button = (id: string, name: string, run: () => void, title?: string): ReactNode => <button type="button" className="soft" data-control={id} title={title} onClick={act(run)}>{name}</button>;
  return (
    <section className="grid-panel" aria-label="Beatgrid editor">
      <header>
        <h2>Beatgrid of {track?.title ?? `deck ${editor.deck + 1}`}</h2>
        <button type="button" className="soft" onClick={() => app.closeGrid()}>Done</button>
      </header>
      {!track || !grid ? <p className="quiet">Load an analysed song on deck {editor.deck + 1} first.</p> : (
        <div className="grid-tools">
          <fieldset><legend>Tempo</legend>
            <label className="bpm-field">BPM<input key={grid.bpm} type="number" step="0.01" min="40" max="240" defaultValue={grid.bpm.toFixed(2)} data-control="grid-bpm" onKeyDown={(e) => { if (e.code === 'Enter') { editor.setBpm(Number(e.currentTarget.value)); app.changed(); } }} onBlur={(e) => { if (Math.abs(Number(e.target.value) - grid.bpm) > 0.004) { editor.setBpm(Number(e.target.value)); app.changed(); } }} /></label>
            {button('grid-halve', 'Halve', () => editor.halve())}{button('grid-double', 'Double', () => editor.double())}
            {button('grid-tap', taps > 0 && taps < 4 ? `Tap ${4 - taps} more` : 'Tap tempo', () => setTaps(editor.tap()), 'Play the song and tap this on every beat')}
          </fieldset>
          <fieldset><legend>The one, the sam</legend>
            {button('grid-one', 'Beat 1 is here', () => editor.oneIsHere(), 'Pause exactly on the first beat of a bar, then press this')}
            {button('grid-back5', '−5 ms', () => editor.shift(-5))}{button('grid-back1', '−1 ms', () => editor.shift(-1))}
            {button('grid-forward1', '+1 ms', () => editor.shift(1))}{button('grid-forward5', '+5 ms', () => editor.shift(5))}
          </fieldset>
          <fieldset><legend>Beats in a bar</legend>
            <span className="choice">{([3, 4, 6, 7] as BeatsPerBar[]).map((n) => <button key={n} type="button" aria-pressed={grid.beatsPerBar === n} className={grid.beatsPerBar === n ? 'on' : ''} onClick={act(() => editor.setBeats(n))}>{n}</button>)}</span>
          </fieldset>
          <fieldset><legend>Tempo that moves</legend>
            {button('grid-anchor', 'Pin this beat', () => editor.anchorHere(), 'Pause exactly on a beat that has drifted, then pin it. The tempo in between bends to fit.')}
            {grid.anchors.length > 1 && button('grid-clear', `Remove ${grid.anchors.length - 1} pins`, () => editor.clearAnchors())}
          </fieldset>
          <fieldset><legend>Check</legend>
            <button type="button" className="soft" aria-pressed={editor.metronome} data-control="grid-click" onClick={act(() => { editor.metronome = !editor.metronome; })}>{editor.metronome ? 'Stop the click' : 'Click over the song'}</button>
            <button type="button" className="soft" aria-pressed={track.gridChecked} data-control="grid-checked" onClick={act(() => { desk.library.update(track.id, { gridChecked: !track.gridChecked }); })}>{track.gridChecked ? 'Checked' : 'Mark as checked'}</button>
          </fieldset>
        </div>
      )}
      <p className="quiet">Play from a clean kick and switch on the click. When click and kick sound like one hit, the grid is right.</p>
    </section>
  );
}

function ImportPanel(): ReactNode {
  const app = useApp();
  const [result, setResult] = useState<{ added: number; problems: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const bring = async (paths: string[]): Promise<void> => {
    if (paths.length === 0) return;
    setBusy(true);
    setResult(null);
    try { setResult(await app.importSongs(paths)); } finally { setBusy(false); }
  };
  const drop = (e: DragEvent): void => { e.preventDefault(); void bring([...e.dataTransfer.files].map((f) => app.bridge.pathOf(f)).filter(Boolean)); };
  return (
    <div className="sheet" role="dialog" aria-label="Add songs" onKeyDown={(e) => { if (e.code === 'Escape' && !busy) app.openImport(false); }}>
      <div className="sheet-card import" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
        <h2>Add your songs</h2>
        <p>Choose files or a whole folder, or drop them here. MP3, WAV, FLAC, M4A, AAC and OGG work. Your files stay where they are.</p>
        <p className="quiet">Downloads from Spotify, Apple Music, JioSaavn and other streaming apps are locked, so no DJ program can load them. Use songs you own as files.</p>
        {busy && <p role="status">{app.library.busy ? `${app.library.busy.label}, ${app.library.busy.done} of ${app.library.busy.total}` : 'Working'}</p>}
        {result && <p role="status" className="result">{result.added === 0 ? 'No new songs were added.' : result.added === 1 ? 'One song added.' : `${result.added} songs added.`}</p>}
        {result && result.problems.length > 0 && <ul className="problems">{result.problems.slice(0, 40).map((p, i) => <li key={i}>{p}</li>)}</ul>}
        <div className="row">
          <button type="button" className="main" autoFocus disabled={busy} onClick={() => { void app.bridge.call('pickFiles').then(bring); }}>Choose files</button>
          <button type="button" className="soft" disabled={busy} onClick={() => { void app.bridge.call('pickFolder').then(bring); }}>Choose a folder</button>
          <button type="button" className="plain" disabled={busy} onClick={() => app.openImport(false)}>Close</button>
        </div>
      </div>
    </div>
  );
}

export function DeskView({ name, onLeave, strip, side, footer, compact = false }: { name: string; onLeave: (() => void) | null; strip?: ReactNode; side?: ReactNode; footer?: ReactNode; compact?: boolean }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  useEffect(() => { app.deskOpen = true; const stop = listen(app); return () => { app.deskOpen = false; stop(); }; }, [app]);
  const waves = desk.can('waves') || desk.hidden.has('waves');
  const size = desk.level >= 6 ? 'large' : desk.level >= 4 ? 'medium' : 'small';
  return (
    <main className={`desk size-${size} ${waves ? 'with-waves' : ''}`} data-level={desk.level}>
      <TopStrip name={name} onLeave={onLeave}>{strip}</TopStrip>
      {waves && <Rhythm />}
      <div className="gear"><DeckPanel deck={0} /><Mixer /><DeckPanel deck={1} /></div>
      <div className="bottom">
        {side}
        {app.grid ? <GridPanel /> : <TrackBrowser compact={compact} />}
      </div>
      {footer}
      {app.importing && <ImportPanel />}
    </main>
  );
}
