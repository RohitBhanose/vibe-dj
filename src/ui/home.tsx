import { useEffect, useState, type ReactNode } from 'react';
import { SKILL_NAMES } from '@/judge/coach';
import {
  drillById, drillsOf, gigOf, gigOpen, LEVELS, levelComplete, levelOpen, nextUp, planSession, stageOpen, STAGES, starsOf, weekOf, WEEK_GOAL, type LevelInfo, type StageInfo,
} from '@/lessons/curriculum';
import { Loading } from '@/desk/widgets';
import { OWN } from '@/shared/tuning';
import { SKILLS, type StarLevel } from '@/shared/types';
import { useApp, useLibrary } from './app';
import { Star, Stars } from './lesson-card';
import { Venue } from './venues';

/** The drills of one level, opened from the map. */
function LevelSheet({ level, onClose }: { level: LevelInfo; onClose: () => void }): ReactNode {
  const { progress, lessons } = useApp();
  return (
    <div className="sheet" role="dialog" aria-label={level.title} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.code === 'Escape') onClose(); }}>
      <div className="sheet-card level-sheet">
        <header><h2>{level.title}</h2><button type="button" className="plain" onClick={onClose} autoFocus>Close</button></header>
        <ul>
          {drillsOf(level.n).map((d) => (
            <li key={d.id}>
              <div><strong>{d.title}{d.optional && <em>side quest</em>}</strong><span>{d.why}</span></div>
              <div className="star-buttons" role="group" aria-label={`Play ${d.title}`}>
                {([1, 2, 3] as StarLevel[]).map((n) => <button key={n} type="button" title={['', 'Play with help', 'Play on your own', 'Play for mastery'][n]} aria-label={`${d.title} at ${n} ${n === 1 ? 'star' : 'stars'}`} onClick={() => lessons.open(d.id, n)}><Star on={starsOf(progress, d.id) >= n} size={20} /></button>)}
              </div>
            </li>
          ))}
        </ul>
        <p className="quiet">{level.note ?? 'Two stars in every drill complete the level.'}</p>
      </div>
    </div>
  );
}

function Place({ stage, onLevel }: { stage: StageInfo; onLevel: (level: LevelInfo) => void }): ReactNode {
  const app = useApp();
  const { progress, settings, lessons } = app;
  const open = stageOpen(progress, settings, stage.n);
  const [waking, setWaking] = useState(false);
  const fresh = open && stage.n > 1 && !settings.openAll && !progress.lit.includes(stage.n);
  useEffect(() => {
    if (!fresh) return undefined;
    // The lights go on once, in front of the player.
    const on = setTimeout(() => setWaking(true), 500);
    const done = setTimeout(() => app.saveProgress({ ...app.progress, lit: [...app.progress.lit, stage.n] }), 2300);
    return () => { clearTimeout(on); clearTimeout(done); };
  }, [app, fresh, stage.n]);
  const gig = gigOf(stage.n);
  const record = gig ? progress.gigs[gig.id] : undefined;
  const canPlay = gig !== undefined && gigOpen(progress, settings, stage.n);
  return (
    <section className={`place ${open ? 'open' : ''}`} aria-label={stage.title}>
      <Venue venue={stage.venue} lit={open && !(fresh && !waking)} waking={waking && fresh} title={stage.title} />
      <h2>{stage.title}</h2>
      <ul>
        {stage.levels.map((n) => {
          const level = LEVELS[n - 1]!;
          const drills = drillsOf(n);
          const usable = levelOpen(progress, settings, n) && drills.length > 0;
          return (
            <li key={n}>
              <button type="button" disabled={!usable} className={`level ${levelComplete(progress, n) ? 'complete' : ''}`} onClick={() => onLevel(level)}>
                <b>{n}</b><span><strong>{level.title}</strong><small>{level.line}</small></span>
                {usable && <span className="level-stars" role="img" aria-label={`${drills.reduce((sum, d) => sum + starsOf(progress, d.id), 0)} of ${drills.length * 3} stars`}>{drills.map((d) => <i key={d.id} data-stars={starsOf(progress, d.id)} />)}</span>}
              </button>
            </li>
          );
        })}
        {gig && (
          <li>
            <button type="button" disabled={!canPlay} className={`level gig-row ${record?.passed ? 'complete' : ''}`} onClick={() => { void lessons.openGig(gig); }}>
              <span><strong>{gig.title}</strong><small>{record?.passed ? `Played, ${record.score} points` : `Gig, ${gig.minutes} minutes`}</small></span>
              {canPlay && <em>{record ? 'Play again' : 'Play'}</em>}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

export function Skills(): ReactNode {
  const { progress } = useApp();
  if (SKILLS.every((s) => progress.skills[s] === null)) return <section className="skills" aria-label="Your skills"><h3>Your hands and ears</h3><p className="quiet">Six bars will grow here with your first mixes: beatmatching, tempo, phrasing, bass control, loudness and flow.</p></section>;
  return (
    <section className="skills" aria-label="Your skills">
      <h3>Your hands and ears</h3>
      <dl>
        {SKILLS.map((s) => { const v = progress.skills[s]; return <div key={s}><dt>{SKILL_NAMES[s]}</dt><dd>{v === null ? <span className="quiet">not measured yet</span> : <><b style={{ width: `calc((100% - 34px) * ${Math.max(2, v) / 100})` }} /><span>{Math.round(v)}</span></>}</dd></div>; })}
      </dl>
    </section>
  );
}

function Week(): ReactNode {
  const { progress } = useApp();
  const week = weekOf(progress, Date.now());
  const done = week.filter(Boolean).length;
  return (
    <div className="week" title="A day counts once you pass a drill or play a gig. Any four days make a full week." role="img" aria-label={`${done} of ${WEEK_GOAL} days this week`}>
      {week.map((on, i) => <span key={i} className={on ? 'on' : ''}>{'MTWTFSS'[i]}</span>)}
      <small>{done >= WEEK_GOAL ? 'A full week' : done === 0 ? 'Fresh week' : `${done} of ${WEEK_GOAL} days`}</small>
    </div>
  );
}

const PLAN_NAMES = { free: 'Free play', replay: 'Look back at your best and weakest moment' } as const;

function Today(): ReactNode {
  const app = useApp();
  const library = useLibrary();
  const { lessons, progress } = app;
  const up = nextUp(progress);
  const first = Object.keys(progress.drills).length === 0;
  const plan = lessons.session?.steps ?? planSession(progress);
  return (
    <section className="today" aria-label="Today">
      {first ? (
        <div>
          <h1>Put on your earphones</h1>
          <p>You need no training, only your ears. In a few minutes you will change songs in front of a room.</p>
        </div>
      ) : up.kind === 'drill' ? (
        <div><h1>{up.drill.title}</h1><p>{up.drill.why}</p></div>
      ) : up.kind === 'gig' ? (
        <div><h1>{up.gig.title}</h1><p>{up.gig.brief}</p></div>
      ) : <div><h1>Everything is lit</h1><p>You have played every stage. The desk is yours now, and the third star in each drill is still there to win.</p></div>}
      <div className="card-row">
        {up.kind === 'drill' && <button type="button" className="main large" autoFocus onClick={() => lessons.open(up.drill.id, up.stars)}>{first ? 'Make some sound' : 'Play it'}{!first && <Stars of={up.stars} size={15} />}</button>}
        {up.kind === 'gig' && <button type="button" className="main large" autoFocus onClick={() => { void lessons.openGig(up.gig); }}>Start the night</button>}
        {up.kind === 'done' && <><button type="button" className="main large" autoFocus onClick={() => app.open({ name: 'graduation' })}>Your big night</button><button type="button" className="soft large" onClick={() => app.open({ name: 'help', at: 'moving' })}>Where to go from here</button></>}
        {first && library.usable.length < OWN.enough && <button type="button" className="soft large" onClick={() => app.openImport()}>Use my own songs</button>}
        {!first && (lessons.session
          ? <><button type="button" className="soft large" onClick={() => lessons.playStep()}>Carry on with the session</button><button type="button" className="plain" onClick={() => lessons.stopSession()}>End it</button></>
          : <button type="button" className="soft large" onClick={() => lessons.startSession()}>25-minute session</button>)}
      </div>
      {!first && (
        <ol className="plan">
          {plan.map((s, i) => <li key={i} className={lessons.session && i < lessons.session.at ? 'past' : lessons.session?.at === i ? 'now' : ''}>{s.kind === 'drill' ? <>{s.role === 'warm-up' ? 'Warm up: ' : 'New: '}{drillById(s.id)?.title}</> : s.kind === 'gig' ? up.kind === 'gig' ? up.gig.title : 'Gig' : s.kind === 'free' ? `${PLAN_NAMES.free}, ${s.minutes} minutes` : PLAN_NAMES.replay}</li>)}
        </ol>
      )}
    </section>
  );
}

export function Home(): ReactNode {
  const app = useApp();
  const library = useLibrary();
  const [level, setLevel] = useState<LevelInfo | null>(null);
  return (
    <main className="home">
      <header className="home-bar">
        <strong className="wordmark">Vibe DJ</strong>
        <Week />
        {library.busy && <span className="busy" role="status">{library.busy.label}, {library.busy.done} of {library.busy.total} <Loading {...library.busy} /></span>}
        <nav>
          <button type="button" className="soft" title="Bring your own music. The drills use it from then on" onClick={() => app.openImport()}>Add songs</button>
          <button type="button" className="soft" title="Paste a playlist and see which of its songs go together" onClick={() => app.open({ name: 'pairs' })}>Pairs</button>
          <button type="button" className="soft" title="The desk with everything you have unlocked" onClick={() => { void app.openDesk('free'); }}>Free play</button>
          <button type="button" className="soft" title="Every control at once, for exploring" onClick={() => { void app.openDesk('full'); }}>Full desk</button>
          {app.recordings.length > 0 && <button type="button" className="soft" onClick={() => app.show({ name: 'recordings' })}>Recordings</button>}
          <button type="button" className="soft" onClick={() => app.open({ name: 'help' })}>Help</button>
          <button type="button" className="soft" onClick={() => app.open({ name: 'settings' })}>Settings</button>
        </nav>
      </header>
      <div className="places">{STAGES.map((s) => <Place key={s.n} stage={s} onLevel={setLevel} />)}</div>
      <div className="home-foot"><Today /><Skills /></div>
      {level && <LevelSheet level={level} onClose={() => setLevel(null)} />}
    </main>
  );
}
