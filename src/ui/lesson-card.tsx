import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { clamp } from '@/shared/music';
import { DECKS, type StarLevel } from '@/shared/types';
import { useFrame } from '@/desk/frame';
import type { Gauge } from '@/lessons/types';
import { gearText } from '@/desk/gear';
import { barred, practiceNote, stemmed, toSplit } from '@/lessons/cast';
import { drillsOf, starsOf } from '@/lessons/curriculum';
import { useApp, useDesk, useLibrary } from './app';
import { useStems } from './hooks';
import { Calibration } from './calibration';

export function Star({ on, size = 16 }: { on: boolean; size?: number }): ReactNode {
  return <svg className={`star ${on ? 'on' : ''}`} width={size} height={size} viewBox="0 0 20 20" aria-hidden><path d="M10 1.6l2.6 5.5 6 .8-4.4 4.2 1.1 6L10 15.2 4.7 18.1l1.1-6L1.4 7.9l6-.8z" /></svg>;
}
export const Stars = ({ of, size }: { of: number; size?: number }): ReactNode => <span className="stars" role="img" aria-label={of === 1 ? '1 star' : `${of} stars`}>{[1, 2, 3].map((n) => <Star key={n} on={n <= of} size={size} />)}</span>;

const HELP: Record<StarLevel, string> = { 1: 'With help: the controls you need glow, and a meter shows how close you are.', 2: 'On your own. Two stars in every drill open the next level.', 3: 'Tight limits, and by ear where the ear can do it. For the love of it.' };

/** The controls of the current step glow. One rule in a style sheet reaches every control on the desk. */
/** Where a control is on the screen. In a narrow deck the names of the pad pages are in one drop-down, so that stands for each of them. */
const spot = (id: string): string => {
  const page = /^(\d)\.page-/.exec(id);
  return `[data-control="${CSS.escape(id)}"]${page ? `,[data-pages="${page[1]}"]` : ''}`;
};

export function Glow({ ids }: { ids: string[] }): ReactNode {
  const all = ids.join(' ');
  // In a long editor the control the player needs may be below the edge.
  useEffect(() => { document.querySelector(ids.map((id) => `.editor [data-control="${CSS.escape(id)}"]`).join(',') || '.nothing')?.scrollIntoView({ block: 'nearest' }); },
    // The list is made anew at every look, so its text stands for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all]);
  if (ids.length === 0) return null;
  const at = ids.map(spot).join(',');
  return <style>{`:is(${at}):not(#x){outline:2px solid var(--game);outline-offset:var(--glow-gap,2px);animation:glow 1.4s ease-in-out infinite}`}</style>;
}

/** The bigger desk of a new level. It only speaks when something new can be seen in this drill. */
function NewGear({ level }: { level: number }): ReactNode {
  const { controls } = useApp();
  const [there, setThere] = useState(false);
  useLayoutEffect(() => setThere([...document.querySelectorAll(controls.joining(level).map(spot).join(','))].some((el) => el.getClientRects().length > 0)), [controls, level]);
  return there && <><p className="opened">What glows is new.</p><Glow ids={controls.joining(level)} /></>;
}

function GaugeView({ gauge }: { gauge: Gauge }): ReactNode {
  const needle = useRef<HTMLElement>(null);
  const number = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  useFrame(() => {
    const value = gauge.read();
    if (!needle.current || !number.current) return;
    needle.current.style.opacity = value === null ? '0.2' : '1';
    if (value === null) { number.current.textContent = ''; return; }
    shown.current += (value - shown.current) * 0.25;
    needle.current.style.left = `${50 + (clamp(shown.current / gauge.range, -1, 1) * 50)}%`;
    needle.current.classList.toggle('in', Math.abs(value) <= gauge.within);
    number.current.textContent = `${Math.abs(shown.current).toFixed(gauge.digits)} ${gauge.unit}`;
  });
  const width = clamp((gauge.within / gauge.range) * 100, 3, 100);
  return (
    <div className="gauge" aria-label={gauge.label}>
      <div className="gauge-text"><span>{gauge.ends[0]}</span><span ref={number} className="gauge-number" /><span>{gauge.ends[1]}</span></div>
      <div className="gauge-bar"><b style={{ width: `${width}%` }} /><i ref={needle} /></div>
    </div>
  );
}

function StarPicker(): ReactNode {
  const { lessons, progress } = useApp();
  const { drill, stars } = lessons;
  if (!drill) return null;
  const got = starsOf(progress, drill.id);
  return (
    <div className="star-picker" role="radiogroup" aria-label="How hard">
      {([1, 2, 3] as StarLevel[]).map((n) => (
        <button key={n} type="button" role="radio" aria-checked={stars === n} className={stars === n ? 'on' : ''} title={HELP[n]} onClick={() => lessons.setStars(n)}>
          <Stars of={n} size={14} /><span>{['', 'With help', 'On your own', 'Mastery'][n]}</span>{got >= n && <em>done</em>}
        </button>
      ))}
    </div>
  );
}

/** Titles of downloads can be long, and the card is small. */
const brief = (title: string, most = 34): string => (title.length > most ? `${title.slice(0, most - 2).trimEnd()}…` : title);

/** Which songs the drill will play: the player's choice for each deck, and the list the rest comes from. One line says what stands in the way. */
function Songs({ note }: { note: string | undefined }): ReactNode {
  const app = useApp();
  const library = useLibrary();
  const { deckSongs, songsFrom } = app.settings;
  const lists = useMemo(() => library.lists.filter((l) => library.view(l.id, '', 'order', false).some((t) => barred(t) === null)),
    // The library changes in place, so its version stands for its content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [library, library.version]);
  const needs = app.lessons.drill?.practice?.stems ?? [];
  const own = DECKS.flatMap((deck) => {
    const track = library.get(deckSongs[deck] ?? '');
    if (!track) return [];
    const problem = barred(track);
    return [{ deck, track, problem, bare: problem === null && needs.includes(deck) && !track.source.startsWith('practice:') && !stemmed(library, track.id) }];
  });
  const problem = own.find((x) => x.problem !== null);
  const refused = problem && `${brief(problem.track.title)} cannot play here: ${problem.problem!}.`;
  const bare = own.filter((x) => x.bare).map((x, _i, all) => brief(x.track.title, all.length > 1 ? 22 : 34));
  // With a rough split "Make stems" is no way out, and the note says what is.
  const unsplit = bare.length > 0 && !(note && library.stems.engine.kind === 'rough')
    ? `${bare.join(' and ')} ${bare.length > 1 ? 'have' : 'has'} no stems yet, so ${note ? 'practice songs play' : bare.length > 1 ? 'other songs play' : 'another song plays'} here.` : undefined;
  const split = app.lessons.drill ? toSplit(app.lessons.drill, library, app.settings) : [];
  const jobs = app.stems.jobs.filter((j) => j.state !== 'failed');
  const busy = jobs.find((j) => j.state === 'working') ?? jobs[0];
  const failed = app.stems.jobs.find((j) => j.state === 'failed' && split.includes(j.id));
  const line = failed ? `${brief(failed.title)}: ${failed.note}` : refused ?? unsplit ?? note;
  return (<>
    {problem ? <p className="quiet">{refused}</p> : needs.length > 0 && busy ? <p className="quiet" role="status">{`${busy.progress === 0 ? `Getting ready to take ${brief(busy.title)} apart.` : `Taking ${brief(busy.title)} apart, ${Math.round(busy.progress * 100)}%.`}${jobs.length > 1 ? ` ${jobs.length - 1} more to go.` : ''}${note ? ' You can start with practice songs meanwhile.' : ' You can start already.'}`}</p>
      : line && <p className="quiet">{line}{split.length > 0 && <>{' '}<button type="button" className="plain" data-control="card-stems" title="Take a few of your songs apart into voice, drums, bass and instruments, so that this drill can play them." onClick={() => app.stems.add(split)}>Make stems</button></>}</p>}
    <div className="songs-row">
      {own.length === 0 && (!note || split.length > 0) && <span className="quiet">{note ? 'Load the songs you want taken apart, or just press Start.' : 'Load the songs you want on the decks, or just press Start.'}</span>}
      {own.map(({ deck, track }) => <span key={deck} className={`pick deck-${deck + 1}`}><b>{deck + 1}</b><span>{track.title}</span><button type="button" aria-label={`Take ${track.title} off deck ${deck + 1}`} onClick={() => app.lessons.choose(deck, null)}>×</button></span>)}
      {lists.length > 0 && (
        <label>Songs from <select value={lists.some((l) => l.id === songsFrom) ? songsFrom! : ''} onChange={(e) => { void app.saveSettings({ songsFrom: e.target.value || null }); }}>
          <option value="">all my songs</option>
          {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></label>
      )}
    </div>
  </>);
}

/** Beside the track list, a new one for every drill: what to do, how it is going, and what came of it. */
export function LessonCard(): ReactNode {
  const app = useApp();
  useDesk();
  // Stems that finish while the player reads the card change what it says.
  useStems();
  const { lessons } = app;
  const { drill, stage, phase, stars } = lessons;
  const [calibrating, setCalibrating] = useState(false);
  if (!drill) return null;
  const taps = drill.steps.some((s) => Array.isArray(s.on) && s.on.includes('tap'));
  const needsEar = taps && app.settings.latency[app.latencyKey] === undefined;
  // The first time the player sees the bigger desk.
  const fresh = drill.level > 1 && !lessons.shown && drillsOf(drill.level).every((d) => !app.progress.drills[d.id]);

  if (calibrating) return <section className="card"><Calibration onDone={() => setCalibrating(false)} /></section>;
  if (stage?.problem) {
    return (
      <section className="card"><h2>{drill.title}</h2><p>{stage.problem}</p><div className="card-row"><button type="button" className="main" onClick={() => { void lessons.start(); }}>Try again</button></div></section>
    );
  }
  if (phase === 'brief') {
    // The player expects to hear their own songs, so a drill that cannot use them says why.
    const note = app.library.ownOnly ? practiceNote(drill, app.library) : undefined;
    return (
      <section className="card brief" aria-label="Drill">
        <div className="brief-head"><h2>{lessons.shown ? 'Now you' : drill.title}</h2>{fresh && <NewGear level={drill.level} />}</div>
        <p className="why">{drill.why}</p>
        <p className="aim">{drill.aim(stars)}</p>
        {lessons.choosing ? <Songs note={note} /> : note && <p className="quiet">{note}</p>}
        <div className="brief-foot">
          <StarPicker />
          <div className="card-row">
            {needsEar ? <button type="button" className="main" autoFocus onClick={() => setCalibrating(true)}>First, tune the tapping</button>
              : <button type="button" className="main" autoFocus onClick={() => { void lessons.start(); }}>Start</button>}
            {drill.demo && <button type="button" className="soft" onClick={() => { void lessons.start(true); }}>{lessons.shown ? 'Watch again' : 'Watch me'}</button>}
            {taps && !needsEar && <button type="button" className="plain" onClick={() => setCalibrating(true)}>Tune the tapping</button>}
          </div>
        </div>
      </section>
    );
  }
  if (!stage) return null;
  const { result } = stage;
  if (result && phase === 'done') {
    const next = lessons.next();
    return (
      <section className={`card result ${result.passed ? 'won' : ''}`} aria-label="Result">
        <h2>{result.passed ? <><Stars of={stars} size={22} /> {drill.title}</> : 'Not yet'}</h2>
        <p role="status">{result.text}</p>
        {result.passed && lessons.opened !== null && <p className="opened">{lessons.opened === 0 ? 'The gig is open. Your first people are waiting.' : `Level ${lessons.opened} is open. New on your desk: ${gearText(lessons.opened)}.`}</p>}
        <div className="card-row">
          {result.passed ? <button type="button" className="main" autoFocus onClick={next.go}>{next.label}</button> : <button type="button" className="main" autoFocus onClick={() => { void lessons.start(); }}>Try again</button>}
          {result.passed ? <button type="button" className="soft" onClick={() => { void lessons.start(); }}>Once more</button> : drill.demo && <button type="button" className="soft" onClick={() => { void lessons.start(true); }}>Watch me</button>}
          {result.passed && stars < 3 && <button type="button" className="soft" onClick={() => lessons.setStars((stars + 1) as StarLevel)}>{`Try for ${stars + 1} stars`}</button>}
          {!result.passed && stars > 1 && <button type="button" className="soft" onClick={() => lessons.setStars((stars - 1) as StarLevel)}>Easier</button>}
          {!result.passed && lessons.session && <button type="button" className="plain" onClick={next.go}>{next.label}</button>}
        </div>
      </section>
    );
  }
  const step = drill.steps[Math.min(stage.step, drill.steps.length - 1)]!;
  const demo = phase === 'demo';
  return (
    <section className="card running" aria-label="Drill">
      <header><h2>{demo ? 'Watch and listen' : drill.title}</h2>{demo && <button type="button" className="plain" onClick={() => lessons.endDemo()}>Stop</button>}</header>
      {stage.call && <p className="call" role="status">{stage.call}</p>}
      <ol className="steps">
        {drill.steps.map((s, i) => <li key={i} className={!stage.ready ? '' : i === stage.step ? 'now' : i < stage.step ? 'past' : ''} aria-current={stage.ready && i === stage.step ? 'step' : undefined}>{s.text}</li>)}
      </ol>
      {!stage.ready && <p className="quiet">Putting the songs on the decks.</p>}
      {stage.choices.length > 0 && <div className="choices">{stage.choices.map((c, i) => <button key={i} type="button" className="soft" data-control={`choice-${i + 1}`} onClick={() => stage.choose(i)}>{c}</button>)}</div>}
      {taps && <TapPad />}
      {stage.gauge && stars === 1 && <GaugeView gauge={stage.gauge} />}
      <footer>
        {stage.goal > 1 && <span className="lamps" role="img" aria-label={`${stage.count} of ${stage.goal} done`}>{Array.from({ length: stage.goal }, (_, i) => <i key={i} className={i < stage.count ? 'on' : ''} />)}</span>}
        {Number.isFinite(stage.allowed) && <span className="slips">{stage.misses === 0 ? `${stage.allowed} ${stage.allowed === 1 ? 'slip' : 'slips'} allowed` : `Slips: ${stage.misses} of ${stage.allowed}`}</span>}
      </footer>
      {stage.ready && (stars === 1 || demo) && <Glow ids={typeof step.on === 'function' ? step.on(stage) : step.on ?? []} />}
    </section>
  );
}

/** Space, on screen. It lights with every tap, and it can be clicked too. */
function TapPad(): ReactNode {
  const app = useApp();
  const pad = useRef<HTMLButtonElement>(null);
  const flash = (): void => { const el = pad.current; if (!el) return; el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 110); };
  useEffect(() => {
    const down = (e: KeyboardEvent): void => { if (e.code === 'Space' && !e.repeat) flash(); };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  }, []);
  useFrame(() => { if (app.lessons.hands?.at === 'tap' && app.lessons.hands.pressed) flash(); });
  return <button ref={pad} type="button" tabIndex={-1} className="tap-pad" data-control="tap" onPointerDown={(e) => { app.onTap?.(e.timeStamp); flash(); }}>Space</button>;
}

/** The hand of the demo, gliding from control to control. */
export function GhostHand(): ReactNode {
  const app = useApp();
  const hand = useRef<SVGSVGElement>(null);
  const place = useRef<{ x: number; y: number } | null>(null);
  const seen = useRef<string | null>(null);
  useFrame(() => {
    const el = hand.current;
    const { hands } = app.lessons;
    if (!el) return;
    const target = hands?.at ? document.querySelector<HTMLElement>(`[data-control="${CSS.escape(hands.at)}"]`) : null;
    if (target?.closest('.editor') && seen.current !== hands!.at) target.scrollIntoView({ block: 'nearest' });
    seen.current = hands?.at ?? null;
    if (!target) { el.style.opacity = '0'; place.current = null; return; }
    const cap = target.querySelector('i');
    const box = (cap && target.classList.contains('fader-track') ? cap : target).getBoundingClientRect();
    const goal = { x: box.left + box.width / 2, y: box.top + Math.min(box.height / 2, 60) };
    const p = place.current ?? { x: window.innerWidth / 2, y: window.innerHeight };
    p.x += (goal.x - p.x) * 0.16;
    p.y += (goal.y - p.y) * 0.16;
    place.current = p;
    el.style.opacity = '1';
    el.style.transform = `translate(${p.x - 15}px, ${p.y - 4}px) scale(${hands!.pressed ? 0.88 : 1})`;
  });
  return (
    <svg ref={hand} className="ghost" width="46" height="58" viewBox="0 0 46 58" aria-hidden>
      <path d="M15 3c2.7 0 4.6 2 4.6 4.7V24l12 2.3c5.7 1.1 9.3 5.4 8.7 11.2l-.9 8.5c-.7 6-5.4 10-11.4 10h-5.5c-4 0-7.5-1.8-10-5L4.4 38.6c-1.7-2.3-1.3-5.2.8-6.7 1.8-1.3 4-.9 5.5.8V7.7C10.7 5 12.5 3 15 3z" />
    </svg>
  );
}
