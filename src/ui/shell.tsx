import { useEffect, type ReactNode } from 'react';
import { DeskView } from '@/desk/view';
import { formatTime } from '@/shared/music';
import { Live } from '@/desk/widgets';
import { useApp } from './app';
import { CoachLine } from './coach-line';
import { FullScreenButton } from './full-screen';
import { GigCard } from './gig-card';
import { Graduation } from './graduation';
import { Help } from './help';
import { Home } from './home';
import { ImportPanel } from './import-panel';
import { listen } from './keyboard';
import { GhostHand, LessonCard } from './lesson-card';
import { PairsPage } from './pairs';
import { Recordings, Replay } from './replay';
import { Settings } from './settings';

export function Shell(): ReactNode {
  const app = useApp();
  useEffect(() => { void app.library.preparePractice().then(() => app.library.findMoved()).then(() => app.library.renew()); }, [app]);
  useEffect(() => listen(app), [app]);
  return <><Screen /><FullScreenButton />{app.importing && <ImportPanel />}</>;
}

function Screen(): ReactNode {
  const app = useApp();
  const { view, lessons } = app;
  const leave = (): void => { void app.leaveToMap(); };
  switch (view.name) {
    case 'home': return <Home />;
    case 'drill': return <><DeskView name={lessons.drill?.title ?? ''} onLeave={leave} strip={<CoachLine />} side={<LessonCard key={lessons.drill?.id} />} compact={!lessons.drill?.library} /><GhostHand /></>;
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
    case 'pairs': return <PairsPage />;
    case 'settings': return <Settings key={view.at} at={view.at} />;
    case 'help': return <Help key={view.at} at={view.at} />;
    case 'graduation': return <Graduation gig={view.gig} />;
  }
}
