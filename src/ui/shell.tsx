import { useEffect, type ReactNode } from 'react';
import { DeskView } from '@/desk/view';
import { formatTime } from '@/shared/music';
import { Live } from '@/desk/widgets';
import { useApp } from './app';
import { CoachLine } from './coach-line';
import { GigCard } from './gig-card';
import { Home } from './home';
import { GhostHand, LessonCard } from './lesson-card';
import { Recordings, Replay } from './replay';

export function Shell(): ReactNode {
  const app = useApp();
  useEffect(() => { void app.library.preparePractice(); }, [app]);
  const { view, lessons } = app;
  const leave = (): void => { void app.leaveToMap(); };
  switch (view.name) {
    case 'home': return <Home />;
    case 'drill': return <><DeskView name={lessons.drill?.title ?? ''} onLeave={leave} strip={<CoachLine />} side={<LessonCard />} compact={!lessons.drill?.library} /><GhostHand /></>;
    case 'gig': return <DeskView name={lessons.gig?.gig.title ?? ''} onLeave={leave} strip={<CoachLine />} side={<GigCard />} />;
    case 'desk': return (
      <DeskView
        name={view.mode === 'full' ? 'Full desk' : 'Free play'} onLeave={leave} strip={<CoachLine />}
        extra={(
          <>
            {app.freeUntil !== null && <Live className="free-clock" label="Time left" read={() => (app.freeUntil === null ? '' : `${formatTime(Math.max(0, Math.ceil(app.freeUntil - app.engine.now())))} left`)} />}
            {app.chaosOpen && <button type="button" className={`chaos ${app.chaos ? 'on' : ''}`} aria-pressed={app.chaos !== null} title="Random faults while you mix. Put each one right within eight bars." onClick={() => app.setChaos(!app.chaos)}>Chaos mode</button>}
          </>
        )}
      />
    );
    case 'replay': return <Replay key={view.id} id={view.id} gig={view.gig} />;
    case 'recordings': return <Recordings />;
  }
}
