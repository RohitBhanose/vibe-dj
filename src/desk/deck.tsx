import { useRef, type CSSProperties, type ReactNode } from 'react';
import { mod, formatTime, PHRASE_BARS } from '@/shared/music';
import { EFFECTS, type DeckId, type Track } from '@/shared/types';
import { useApp, useDesk } from '@/ui/app';
import { useStems } from '@/ui/hooks';
import { OverviewPainter } from './draw';
import { fit, useFrame } from './frame';
import { openPages, padViews } from './pads';
import { Fader, Jog, Knob, Live, Loading, On, Press } from './widgets';

const beatsText = (n: number): string => (n < 1 ? `1/${Math.round(1 / n)}` : Number.isInteger(n) ? String(n) : n.toFixed(1));

function Overview({ deck }: { deck: DeckId }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef(new OverviewPainter(deck));
  useFrame(() => {
    if (!canvas.current) return;
    const { ctx, width, height, ratio } = fit(canvas.current);
    painter.current.paint(ctx, width, height, ratio, app.engine, desk.hidden.has('waves') ? null : app.waves[deck]);
    // For a screen reader, once a second.
    const length = Math.floor(app.engine.decks[deck].track?.duration ?? 0);
    const at = Math.min(length, Math.max(0, Math.floor(app.engine.position(deck))));
    const text = length === 0 ? 'No song' : `${formatTime(at)} of ${formatTime(length)}`;
    if (canvas.current.getAttribute('aria-valuetext') !== text) {
      for (const [name, value] of [['aria-valuemax', length], ['aria-valuenow', at], ['aria-valuetext', text]] as const) canvas.current.setAttribute(name, String(value));
    }
  });
  const jump = (x: number, el: HTMLElement): void => {
    const box = el.getBoundingClientRect();
    const track = app.engine.decks[deck].track;
    if (track) app.engine.seek(deck, ((x - box.left) / box.width) * track.duration);
  };
  return (
    <canvas
      ref={canvas} className="overview" data-control={`${deck + 1}.overview`} role="slider" tabIndex={0} aria-label={`Position in the song on deck ${deck + 1}`} aria-valuemin={0} aria-valuenow={0} title="The whole song. Click to go there."
      onPointerDown={(e) => { if (e.button === 0) jump(e.clientX, e.currentTarget); }}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight')) return;
        e.preventDefault();
        app.engine.seek(deck, app.engine.position(deck) + (e.code === 'ArrowRight' ? 5 : -5));
      }}
    />
  );
}

/** Lamps for the beats of the bar and the bars of the phrase. The first lamp is the one, the sam. */
function Counter({ deck }: { deck: DeckId }): ReactNode {
  const { engine } = useDesk();
  const box = useRef<HTMLDivElement>(null);
  const last = useRef('');
  const beats = engine.grid(deck)?.beatsPerBar ?? 4;
  useFrame(() => {
    const beat = engine.heardBeat(deck);
    const loaded = beat !== null;
    const inBar = loaded ? mod(Math.floor(beat + 0.02), beats) : -1;
    const bar = loaded ? mod(Math.floor((beat + 0.02) / beats), PHRASE_BARS) : -1;
    const key = `${inBar} ${bar}`;
    if (!box.current || key === last.current) return;
    last.current = key;
    box.current.querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === inBar));
    box.current.querySelectorAll('b').forEach((el, i) => { el.classList.toggle('on', i === bar); el.classList.toggle('past', i < bar); });
  });
  return (
    <div className="counter" ref={box} data-control={`${deck + 1}.counter`} title="Beats of the bar, then the eight bars of the phrase" aria-hidden>
      <span className="beats">{Array.from({ length: beats }, (_, i) => <i key={`${beats}-${i}`}>{i + 1}</i>)}</span>
      <span className="bars">{Array.from({ length: PHRASE_BARS }, (_, i) => <b key={i} />)}</span>
    </div>
  );
}

function Header({ deck }: { deck: DeckId }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const { engine } = desk;
  const { track } = engine.decks[deck];
  const loading = desk.loading[deck] ? desk.library.get(desk.loading[deck]) : null;
  const left = (): string => { const t = engine.decks[deck].track; return t ? `-${formatTime(Math.ceil(Math.max(0, t.duration - engine.position(deck)) / engine.rate(deck)))}` : ''; };
  return (
    <header className="deck-head">
      {loading && <Loading label={`Loading ${loading.title}`} />}
      {track?.hasCover && <img className="cover" src={`/cover/${encodeURIComponent(track.id)}`} alt="" />}
      <div className="deck-song">
        <strong>{loading ? `Loading ${loading.title}` : track?.title ?? `Deck ${deck + 1} is empty`}</strong>
        <span className="deck-artist"><span>{loading ? 'One moment' : track ? track.artist || 'Unknown artist' : 'Pick a song below and press Load'}</span>
          <On gear="beat">{track?.analysis && !track.source.startsWith('practice:') && app.view.name !== 'gig' && <Press id={`${deck + 1}.beat`} className={`beat-off ${desk.unsure(track) ? 'unsure' : ''}`}>Beat off?</Press>}</On>
        </span>
      </div>
      <On gear="counter"><Counter deck={deck} /></On>
      <div className="deck-numbers">
        <On gear="bpm">{track && <Live className="bpm" label="BPM" read={() => engine.bpm(deck)?.toFixed(engine.decks.some((d) => d.pitch !== 0) ? 2 : 1) ?? ''} />}</On>
        <On gear="key">{track?.analysis && <span className="key" title="Key, for information">{track.analysis.key}</span>}</On>
        {track && <Live className="time" label="Time left" read={left} />}
      </div>
      <Press id={`${deck + 1}.load`} className="load">Load</Press>
      {app.engine.decks[deck].hasStems && track && desk.can('stems') && app.loader.stems.ready[track.id] === 'rough' && <span className="mark" title="Made without the separator, so parts leak into each other.">Rough split</span>}
    </header>
  );
}

function Tempo({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  if (!desk.can('pitch')) return null;
  const n = deck + 1;
  return (
    <div className="tempo">
      <Live className="percent" label="Tempo change" read={() => { const p = desk.engine.decks[deck].pitch; return `${p >= 0.005 ? '+' : p <= -0.005 ? '−' : ''}${Math.abs(p).toFixed(2)}%`; }} />
      <Fader id={`${n}.pitch`} detent />
      <Press id={`${n}.range`} className="small">±{desk.engine.decks[deck].pitchRange}</Press>
      <div className="pair">
        <Press id={`${n}.nudge-`} className="small">−</Press>
        <Press id={`${n}.nudge+`} className="small">+</Press>
      </div>
    </div>
  );
}

/** The pads of this page need stems, so the way to them is right here. */
function NoStems({ track }: { track: Track }): ReactNode {
  const stems = useStems();
  const job = stems.jobs.find((j) => j.id === track.id);
  if (!stems.lacks(track.id)) return <p className="pad-note">The stems are ready and join in a moment.</p>;
  if (job && job.state !== 'failed') return <p className="pad-note">{job.state === 'working' ? `Taking this song apart, ${Math.round(job.progress * 100)}%.` : 'This song waits to be taken apart.'}</p>;
  return <p className="pad-note">{job ? job.note : 'This song has no stems yet.'} <button type="button" className="plain" onClick={() => stems.add([track.id])}>Make stems</button></p>;
}

function Pads({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  const n = deck + 1;
  const pages = openPages(desk);
  if (pages.length === 0) return null;
  const views = padViews(desk, deck);
  const page = pages.find((p) => p.id === desk.padPage[deck]) ?? pages[0]!;
  const stems = page.id === 'stems' || page.id === 'stemsfx';
  const needsStems = stems && desk.engine.decks[deck].track !== null && !desk.engine.decks[deck].hasStems;
  return (
    <div className="pads">
      {pages.length > 1 && (
        <div className="pad-tabs" role="tablist" aria-label={`Pad pages of deck ${n}`}>
          {pages.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={p.id === page.id} className={p.id === page.id ? 'on' : ''} title={p.about} data-control={`${n}.page-${p.id}`} onClick={() => desk.setPadPage(deck, p.id)}>{p.name}</button>
          ))}
        </div>
      )}
      {pages.length > 1 && (
        <div className="pad-pager">
          <button type="button" className="press small" aria-label="Previous pad page" onClick={() => desk.nextPadPage(deck, -1)}>‹</button>
          <select data-pages={n} aria-label={`Pad page of deck ${n}`} title={page.about} value={page.id} onChange={(e) => desk.setPadPage(deck, e.target.value as typeof page.id)}>{pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <Press id={`${n}.padpage`} className="small">›</Press>
        </div>
      )}
      {needsStems && <NoStems track={desk.engine.decks[deck].track!} />}
      <div className={`pad-grid ${views.length === 1 ? 'one' : ''}`}>
        {views.map((v, i) => (
          <button
            key={i} type="button" data-control={`${n}.pad${i + 1}`} disabled={needsStems}
            className={`pad ${v.filled ? 'filled' : ''} ${v.lit ? 'lit' : ''} ${v.out ? 'out' : ''}`} aria-label={`Pad ${i + 1}: ${v.label} ${v.detail}`} title={v.script || 'Write a command for this pad'}
            onPointerDown={(e) => { if (e.button !== 0) return; if (e.shiftKey) { desk.padClear(deck, i); return; } e.currentTarget.setPointerCapture(e.pointerId); desk.padDown(deck, i); }}
            onPointerUp={() => desk.padUp(deck, i)} onPointerCancel={() => desk.padUp(deck, i)}
            onContextMenu={(e) => { e.preventDefault(); desk.padClear(deck, i); }}
            onKeyDown={(e) => { if (e.altKey || e.ctrlKey || e.repeat) return; if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); desk.padDown(deck, i); } else if (e.code === 'Delete') desk.padClear(deck, i); }}
            onKeyUp={(e) => { if (e.code === 'Space' || e.code === 'Enter') desk.padUp(deck, i); }}
          ><strong>{views.length === 1 ? 'Hot cue' : v.label}</strong>{v.detail && <span>{v.detail}</span>}</button>
        ))}
      </div>
    </div>
  );
}

function Loops({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  const n = deck + 1;
  const state = desk.engine.decks[deck];
  if (!desk.can('loop')) return null;
  return (
    <div className="row loops">
      <span className="row-name">Loop</span>
      <Press id={`${n}.loophalf`} className="small">½</Press>
      <Press id={`${n}.loop`} className="wide">{beatsText(state.loop?.beats ?? state.loopBeats)} beats</Press>
      <Press id={`${n}.loopdouble`} className="small">×2</Press>
      <Press id={`${n}.loopin`}>In</Press>
      <Press id={`${n}.loopout`}>Out</Press>
    </div>
  );
}

/** The singer alone, or the band alone, whatever the pads show. */
function Parts({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  const n = deck + 1;
  if (!desk.can('stems')) return null;
  return (
    <div className="row parts">
      <span className="row-name">Stems</span>
      <Press id={`${n}.acapella`}>Acapella</Press>
      <Press id={`${n}.instrumental`}>Instrumental</Press>
    </div>
  );
}

function Effects({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  const n = deck + 1;
  if (!desk.can('effect')) return null;
  return (
    <>
      <div className="row effects">
        <span className="row-name">Effect</span>
        {EFFECTS.map((e) => <Press key={e} id={`${n}.fx-${e}`}>{e[0]!.toUpperCase() + e.slice(1)}</Press>)}
      </div>
      <div className="row release">
        <span className="row-name">Leave</span>
        <Press id={`${n}.echoout`}>Echo out</Press>
        <Press id={`${n}.backspin`}>Backspin</Press>
        <Press id={`${n}.brake`}>Brake</Press>
        <Knob id={`${n}.fxamount`} name="Amount" />
        <Knob id={`${n}.fxlength`} name="Length" />
      </div>
    </>
  );
}

export function DeckPanel({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  const n = deck + 1;
  const state = desk.engine.decks[deck];
  const wheel = desk.can('jog');
  const switches = desk.can('keylock') || desk.can('slip') || desk.can('vinyl');
  const middle = desk.can('hotcue') || desk.can('loop') || desk.can('effect');
  return (
    <section
      className={`deck deck-${n} ${wheel ? 'full' : 'simple'} ${state.playing ? 'playing' : ''}`} style={{ '--deck': `var(--deck-${n})` } as CSSProperties} aria-label={`Deck ${n}`}
      onPointerDownCapture={() => { desk.activeDeck = deck; }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('text/track')) e.preventDefault(); }}
      onDrop={(e) => { const id = e.dataTransfer.getData('text/track'); if (id) { e.preventDefault(); void desk.load(deck, id); } }}
    >
      <Header deck={deck} />
      <Overview deck={deck} />
      <div className="deck-body">
        <Tempo deck={deck} />
        <div className="platter">
          {wheel && <Jog deck={deck} />}
          <div className="transport">
            <Press id={`${n}.cue`} className="big cue">Cue</Press>
            <Press id={`${n}.play`} className="big play" >Play</Press>
            <Press id={`${n}.sync`} className="big sync">Sync</Press>
            <Press id={`${n}.stop`} className="stop">Stop</Press>
          </div>
          {switches && (
            <div className="row switches">
              <Press id={`${n}.keylock`} className="switch">Key lock</Press>
              <Press id={`${n}.slip`} className="switch">Slip</Press>
              <Press id={`${n}.vinyl`} className="switch">Vinyl</Press>
            </div>
          )}
        </div>
        {middle && <div className="perform"><Loops deck={deck} /><Parts deck={deck} /><Effects deck={deck} /><Pads deck={deck} /></div>}
      </div>
    </section>
  );
}
