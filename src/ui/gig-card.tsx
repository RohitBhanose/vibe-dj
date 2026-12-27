import type { ReactNode } from 'react';
import { Live } from '@/desk/widgets';
import { formatTime } from '@/shared/music';
import { useApp, useDesk } from './app';
import { Crowd } from './crowd';

/** Beside the track list during a gig: the floor, the clock and where each rule stands. */
export function GigCard(): ReactNode {
  const app = useApp();
  useDesk();
  const run = app.lessons.gig;
  if (!run) return null;
  return (
    <section className="card gig" aria-label="Gig">
      <Crowd log={run.log} />
      <header>
        <Live className="gig-clock" label="Time left" read={() => (run.log.startedAt === null ? `${run.gig.minutes} minutes` : `${formatTime(Math.ceil(run.remaining))} left`)} />
        <span className="quiet">{run.log.startedAt === null ? 'It starts with your first beat.' : run.log.transitions.length === 0 ? 'No mix yet' : `${run.log.transitions.length} ${run.log.transitions.length === 1 ? 'mix' : 'mixes'}`}</span>
      </header>
      <ul className="rules">
        {run.gig.rules.map((r) => { const s = r.state(run); return <li key={r.code} className={s.ok ? 'ok' : ''}><span>{r.text}</span><strong>{s.now}</strong></li>; })}
      </ul>
    </section>
  );
}
