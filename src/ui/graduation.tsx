import { useState, type CSSProperties, type ReactNode } from 'react';
import { TECHNIQUE_NAMES } from '@/judge/coach';
import { GIGS } from '@/lessons/curriculum';
import { formatTime } from '@/shared/music';
import type { Recording } from '@/shared/model';
import { useApp, type GigEnd } from './app';
import { Skills } from './home';
import { Venue } from './venues';

const LAST = GIGS[GIGS.length - 1]!;
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const listed = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** The songs of the night, each once, at the moment it came in. */
export function setOf({ timeline }: Pick<Recording, 'timeline'>): { title: string; at: number }[] {
  const seen = new Map<string, number>();
  for (const s of [...timeline.spans].sort((a, b) => a.from - b.from)) if (!seen.has(s.title)) seen.set(s.title, s.from);
  return [...seen].map(([title, at]) => ({ title, at }));
}

/** The last page of the path: the night the player just played, everything that led to it, and where to go from here. */
export function Graduation({ gig }: { gig?: GigEnd }): ReactNode {
  const app = useApp();
  const { progress } = app;
  const [told, setTold] = useState<string | null>(null);
  const night = progress.gigs[LAST.id];
  const recording = app.recordings.find((r) => r.id === night?.recordingId);
  const minutes = recording ? Math.max(1, Math.round(recording.duration / 60)) : 0;
  const set = recording ? setOf(recording) : [];
  const techniques = [...new Set(recording?.timeline.transitions.map((t) => TECHNIQUE_NAMES[t.technique].toLowerCase()))];
  const save = async (id: string): Promise<void> => {
    setTold('Saving');
    try { const path = await app.bridge.call('exportRecording', id, 'mp3'); setTold(path ? `Saved to ${path}` : null); } catch (error) { setTold(`That did not work: ${error instanceof Error ? error.message : String(error)}`); }
  };
  return (
    <main className="graduation">
      <header>
        <Venue venue="festival" lit title={LAST.title} />
        <div>
          <h1>You played the whole night</h1>
          {recording ? (
            <p>{minutes === 1 ? 'One minute' : `${minutes} minutes`} in front of the big crowd: {count(set.length, 'song', 'songs')}, {count(recording.timeline.transitions.length, 'mix', 'mixes')}, {night!.score} points, and a few surprises that did not stop you.{techniques.length > 0 && ` You used ${listed(techniques)}.`}</p>
          ) : <p>{night ? `${night.score} points in front of the big crowd, and a few surprises that did not stop you.` : 'The big crowd is waiting.'}</p>}
          <p>Your first desk had five controls. This one had all of them, and you knew them by hand and by ear.</p>
          <div className="card-row">
            {recording && <button type="button" className="main large" autoFocus onClick={() => app.show({ name: 'replay', id: recording.id, gig })}>Listen to your night</button>}
            {recording && <button type="button" className="soft large" onClick={() => { void save(recording.id); }}>Save as MP3</button>}
            <button type="button" className="soft large" onClick={() => app.open({ name: 'help', at: 'moving' })}>Where to go from here</button>
          </div>
          <button type="button" className="plain" onClick={() => app.home()}>To the map</button>
          {told && <p role="status" className="told">{told}</p>}
        </div>
      </header>
      <div className="graduation-body">
        <section aria-label="Your four nights">
          <h2>Your four nights</h2>
          <ol className="nights">
            {GIGS.map((g) => {
              const was = progress.gigs[g.id];
              const tape = app.recordings.find((r) => r.id === was?.recordingId);
              return (
                <li key={g.id}>
                  <strong>{g.title}</strong>
                  <span>{was ? `${new Date(was.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${was.score} points` : 'Not played'}</span>
                  {tape && <button type="button" className="plain" aria-label={`Listen to ${g.title}`} onClick={() => app.show({ name: 'replay', id: tape.id })}>Listen</button>}
                </li>
              );
            })}
          </ol>
        </section>
        {set.length > 0 && <section aria-label="Your set"><h2>Your set</h2><ol className="set" style={{ '--rows': Math.max(6, Math.ceil(set.length / 2)) } as CSSProperties}>{set.map((s) => <li key={s.title}><span>{formatTime(s.at)}</span>{s.title}</li>)}</ol></section>}
        <Skills />
      </div>
    </main>
  );
}
