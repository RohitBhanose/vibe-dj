import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useApp, useDesk } from '@/ui/app';
import { listen } from '@/ui/keyboard';
import { TrackBrowser } from './browser';
import { DeckPanel } from './deck';
import { RhythmPainter } from './draw';
import { EditorPanel } from './editors';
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

const clock = (): string => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function TopStrip({ name, onLeave, extra, children }: { name: string; onLeave: () => void; extra?: ReactNode; children?: ReactNode }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const recorded = (): string => { const t = app.recorder.startedAt; const s = t === null ? 0 : Math.max(0, app.engine.now() - t); return `Recording ${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
  return (
    <header className="strip">
      <button type="button" className="plain leave" onClick={onLeave}>Leave</button>
      <h1>{name}{extra}</h1>
      <div className="strip-middle">{children}</div>
      <div className="strip-tools">
        <On gear="keys"><Press id="keys-open">Keys</Press></On>
        <On gear="midi"><Press id="midi-open">MIDI</Press></On>
        <On gear="sandbox"><Press id="sandbox">Sandbox</Press></On>
        <On gear="mic"><Press id="mic">Microphone</Press></On>
        {app.view.name === 'desk' && <On gear="record"><Press id="record" className="record">{desk.recording ? <Live read={recorded} /> : 'Record'}</Press></On>}
        {app.view.name === 'gig' && app.recorder.running && <Live className="on-air" label="Every gig is recorded by itself" read={recorded} />}
        <On gear="master"><Meter channel={2} across /></On>
        <Live className="clock" label="Time of day" read={clock} />
      </div>
    </header>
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

interface DeskProps { name: string; onLeave: () => void; strip: ReactNode; extra?: ReactNode; side?: ReactNode; compact?: boolean }

export function DeskView({ name, onLeave, strip, extra, side, compact = false }: DeskProps): ReactNode {
  const app = useApp();
  const desk = useDesk();
  useEffect(() => { app.deskOpen = true; const stop = listen(app); return () => { app.deskOpen = false; stop(); }; }, [app]);
  const waves = desk.can('waves') || desk.hidden.has('waves');
  const size = desk.level >= 6 ? 'large' : desk.level >= 4 ? 'medium' : 'small';
  return (
    <main className={`desk size-${size} ${waves ? 'with-waves' : ''}`} data-level={desk.level}>
      <TopStrip name={name} onLeave={onLeave} extra={extra}>{strip}</TopStrip>
      {waves && <Rhythm />}
      <div className="gear"><DeckPanel deck={0} /><Mixer /><DeckPanel deck={1} /></div>
      <div className="bottom">
        {side}
        {desk.panel ? <EditorPanel /> : <TrackBrowser compact={compact} />}
      </div>
      {app.importing && <ImportPanel />}
    </main>
  );
}
