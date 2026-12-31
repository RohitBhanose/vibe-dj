import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@/desk/frame';
import { TECHNIQUE_NAMES } from '@/judge/coach';
import { formatTime } from '@/shared/music';
import type { Moment, Recording } from '@/shared/model';
import { useApp, type GigEnd } from './app';

const Mark = ({ kind }: { kind: Moment['kind'] }): ReactNode => (
  <svg width="15" height="15" viewBox="0 0 16 16" className={`mark-${kind}`} aria-hidden>{kind === 'good' ? <path d="M8 1.5l6.5 12h-13z" /> : kind === 'bad' ? <path d="M8 14.5l-6.5-12h13z" /> : <circle cx="8" cy="8" r="5" />}</svg>
);
const MARK_NAMES = { good: 'Good', bad: 'Rough', info: 'Note' } as const;

/** One recording: both decks as bands, with marks to click. */
function Tape({ recording, playing, onPlay }: { recording: Recording; playing: boolean; onPlay: (on: boolean) => void }): ReactNode {
  const audio = useRef<HTMLAudioElement>(null);
  const head = useRef<HTMLElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const [focus, setFocus] = useState<Moment | null>(null);
  const { timeline, duration } = recording;
  const total = Math.max(1, duration);
  const x = (t: number): string => `${Math.min(100, (t / total) * 100)}%`;
  useEffect(() => { const el = audio.current; if (!el) return; if (playing) void el.play().catch(() => onPlay(false)); else el.pause(); }, [playing, onPlay]);
  useFrame(() => {
    const at = audio.current?.currentTime ?? 0;
    if (head.current) head.current.style.left = x(at);
    if (clock.current) clock.current.textContent = `${formatTime(at)} of ${formatTime(duration)}`;
  });
  const go = (time: number): void => { if (audio.current) audio.current.currentTime = Math.max(0, Math.min(duration - 0.05, time)); onPlay(true); };
  /** Two bars earlier, so that the player hears what led to it. */
  const visit = (m: Moment): void => { setFocus(m); go(m.time - 2 * timeline.barSeconds); };
  return (
    <section className="tape" aria-label={recording.name}>
      <audio ref={audio} src={`/recording/${recording.id}`} preload="auto" onEnded={() => onPlay(false)} />
      <header>
        <button type="button" className="main" onClick={() => onPlay(!playing)}>{playing ? 'Pause' : 'Play'}</button>
        <h2>{recording.name}</h2>
        <span ref={clock} className="tape-clock" />
      </header>
      <div className="lanes" onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) return; const box = e.currentTarget.getBoundingClientRect(); go(((e.clientX - box.left) / box.width) * total); }}>
        {[0, 1].map((d) => <div key={d} className={`lane lane-${d + 1}`}>{timeline.spans.filter((s) => s.deck === d).map((s, i) => <span key={i} style={{ left: x(s.from), width: `calc(${x(s.to - s.from)} - 1px)` }} title={s.title}>{s.title}</span>)}</div>)}
        {timeline.transitions.map((t, i) => <i key={i} className="blend" style={{ left: x(t.from), width: `max(2px, ${x(t.to - t.from)})` }} title={`${TECHNIQUE_NAMES[t.technique]}, ${t.score} points`} />)}
        <b ref={head} className="playhead" />
      </div>
      <div className="marks">{timeline.moments.map((m, i) => <button key={i} type="button" style={{ left: x(m.time) }} className={focus === m ? 'on' : ''} title={m.title} aria-label={`${MARK_NAMES[m.kind]} at ${formatTime(m.time)}: ${m.title}`} onClick={() => visit(m)}><Mark kind={m.kind} /></button>)}</div>
      {timeline.moments.length > 0 ? (
        <ul className="moments">
          {timeline.moments.map((m, i) => <li key={i}><button type="button" className={focus === m ? 'on' : ''} onClick={() => visit(m)}><Mark kind={m.kind} /><span className="when">{formatTime(m.time)}</span><strong>{m.title}</strong><span className="what">{m.detail}</span></button></li>)}
        </ul>
      ) : <p className="quiet">Nothing stood out in this one, good or bad.</p>}
    </section>
  );
}

/** The player's best and weakest transition, in words. */
function Verdict({ recording }: { recording: Recording }): ReactNode {
  const { transitions } = recording.timeline;
  if (transitions.length === 0) return null;
  const sorted = [...transitions].sort((a, b) => b.score - a.score);
  const best = sorted[0]!, worst = sorted[sorted.length - 1]!;
  return (
    <div className="verdict">
      <p><strong>Your best moment, {best.score} points at {formatTime(best.from)}.</strong> {best.sentence}</p>
      {worst !== best && worst.score < 85 && <p><strong>Your weakest, {worst.score} points at {formatTime(worst.from)}.</strong> {worst.sentence}</p>}
    </div>
  );
}

export function Replay({ id, gig }: { id: string; gig?: GigEnd }): ReactNode {
  const app = useApp();
  const [active, setActive] = useState<string | null>(null);
  const recording = app.recordings.find((r) => r.id === id);
  // Then and now: the first gig the player ever played, beside the newest one.
  const first = app.recordings.find((r) => r.gig === 'gig-1');
  const [beside, setBeside] = useState(false);
  const canCompare = recording?.gig && recording.gig !== 'free' && recording.gig !== 'gig-1' && first;
  if (!recording && !gig) return <main className="page"><p>This recording is gone.</p><button type="button" className="main" onClick={() => app.home()}>To the map</button></main>;
  const { session } = app.lessons;
  return (
    <main className="page replay">
      <header className="page-head">
        <button type="button" className="plain" onClick={() => app.home()}>To the map</button>
        <h1>{gig ? (gig.passed ? 'What a night' : 'Not this time') : 'Look back'}</h1>
        <div className="card-row">
          {canCompare && <button type="button" className="soft" aria-pressed={beside} onClick={() => { setActive(null); setBeside(!beside); }}>{beside ? 'Only this one' : 'Then and now'}</button>}
          <button type="button" className="soft" onClick={() => app.show({ name: 'recordings' })}>All recordings</button>
          {session && <button type="button" className="main" onClick={() => app.lessons.playStep()}>Carry on with the session</button>}
        </div>
      </header>
      {gig && (
        <section className={`gig-end ${gig.passed ? 'won' : ''}`}>
          <p className="big" role="status">{gig.text}</p>
          <ul className="rules">{gig.rules.map((r, i) => <li key={i} className={r.ok ? 'ok' : ''}><span>{r.text}</span><strong>{r.now}</strong></li>)}</ul>
          {!gig.passed && <button type="button" className="main" onClick={() => { const g = app.lessons.gigById(gig.id); if (g) void app.lessons.openGig(g); }}>Play it again</button>}
        </section>
      )}
      {recording ? <><Verdict recording={recording} /><Tape recording={recording} playing={active === recording.id} onPlay={(on) => setActive(on ? recording.id : null)} /></>
        : <p className="quiet">This night could not be recorded. Look whether the disk is full.</p>}
      {beside && first && <><p className="quiet">And this is where you started.</p><Tape recording={first} playing={active === first.id} onPlay={(on) => setActive(on ? first.id : null)} /></>}
    </main>
  );
}

export function Recordings(): ReactNode {
  const app = useApp();
  const [asking, setAsking] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const list = [...app.recordings].sort((a, b) => b.createdAt - a.createdAt);
  const save = async (id: string, format: 'wav' | 'mp3'): Promise<void> => {
    setTold('Saving');
    try { const path = await app.bridge.call('exportRecording', id, format); setTold(path ? `Saved to ${path}` : null); } catch (error) { setTold(`That did not work: ${error instanceof Error ? error.message : String(error)}`); }
  };
  return (
    <main className="page">
      <header className="page-head"><button type="button" className="plain" onClick={() => app.home()}>To the map</button><h1>Recordings</h1></header>
      <p className="quiet">Every gig and every mix you record stays here. Free play keeps the last three.</p>
      {told && <p role="status" className="told">{told}</p>}
      {list.length === 0 ? <p>Nothing here yet. Play a gig, or mix two songs in free play.</p> : (
        <ul className="recordings">
          {list.map((r) => {
            const average = r.timeline.transitions.length > 0 ? Math.round(r.timeline.transitions.reduce((s, t) => s + t.score, 0) / r.timeline.transitions.length) : null;
            return (
              <li key={r.id}>
                <button type="button" className="recording" onClick={() => app.show({ name: 'replay', id: r.id })}>
                  <strong>{r.name}</strong>
                  <span>{formatTime(r.duration)}{average === null ? '' : `, ${r.timeline.transitions.length} ${r.timeline.transitions.length === 1 ? 'mix' : 'mixes'}, ${average} points`}</span>
                </button>
                {asking === r.id ? <><span>Delete it for good?</span><button type="button" className="soft" onClick={() => { setAsking(null); void app.deleteRecording(r.id); }}>Delete</button><button type="button" className="plain" onClick={() => setAsking(null)}>Keep</button></>
                  : <><button type="button" className="soft" onClick={() => { void save(r.id, 'mp3'); }}>Save as MP3</button><button type="button" className="soft" onClick={() => { void save(r.id, 'wav'); }}>Save as WAV</button><button type="button" className="plain" onClick={() => setAsking(r.id)}>Delete</button></>}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
