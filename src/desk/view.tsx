import { useEffect, useRef, type ReactNode } from 'react';
import { useApp, useDesk } from '@/ui/app';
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

interface DeskProps { name: string; onLeave: () => void; strip: ReactNode; extra?: ReactNode; side?: ReactNode; compact?: boolean }

export function DeskView({ name, onLeave, strip, extra, side, compact = false }: DeskProps): ReactNode {
  const app = useApp();
  const desk = useDesk();
  useEffect(() => { app.deskOpen = true; return () => { app.deskOpen = false; }; }, [app]);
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
    </main>
  );
}
