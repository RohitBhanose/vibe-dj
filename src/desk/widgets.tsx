import { memo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { keyFor, keyMap } from '@/script/keys';
import { clamp } from '@/shared/music';
import type { DeckId } from '@/shared/types';
import { useApp, useDesk } from '@/ui/app';
import { fit, useFrame } from './frame';
import { JogPainter } from './draw';
import type { Gear } from './gear';

const COMMANDS: Record<string, string> = {
  play: 'play_pause', cue: 'cue', stop: 'stop', sync: 'sync', loop: 'loop', loophalf: 'loop_half', loopdouble: 'loop_double', load: 'load',
  'nudge-': 'pitch_bend -3%', 'nudge+': 'pitch_bend +3%', padpage: 'pad_page +1',
};

/** The name of a control and the key that presses it, for the tooltip. */
function useTitle(id: string): string {
  const desk = useDesk();
  const app = useApp();
  const [deck, name] = id.includes('.') ? id.split('.') as [string, string] : [null, id];
  const pad = /^pad(\d)$/.exec(name);
  const command = pad ? `pad ${pad[1]}` : COMMANDS[name];
  const key = command ? keyFor(keyMap(desk.settings.keys), `deck ${deck} ${command}`) : null;
  const { label } = app.controls.get(id);
  return key ? `${label} (${key})` : label;
}

/** Children appear only once their gear is on the player's desk. */
export function On({ gear, children }: { gear: Gear; children: ReactNode }): ReactNode {
  return useDesk().can(gear) ? children : null;
}

interface PressProps { id: string; children: ReactNode; className?: string; lit?: boolean; style?: CSSProperties }

/** A desk button. It acts the moment it is pressed, not when it is let go, because timing is everything here. */
export function Press({ id, children, className = '', lit, style }: PressProps): ReactNode {
  const app = useApp();
  useDesk();
  const title = useTitle(id);
  const control = app.controls.get(id);
  const held = useRef(false);
  if (!app.controls.visible(id)) return null;
  const on = lit ?? control.lit();
  const down = (): void => { if (held.current) return; held.current = true; if (control.deck !== null) app.desk.activeDeck = control.deck; control.down(); };
  const up = (): void => { if (!held.current) return; held.current = false; control.up(); };
  return (
    <button
      type="button" className={`press ${on ? 'lit' : ''} ${className}`} data-control={id} title={title} aria-label={control.label} aria-pressed={on} style={style}
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); down(); }}
      onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onBlur={up}
      onKeyDown={(e) => { if ((e.code === 'Space' || e.code === 'Enter') && !e.altKey && !e.ctrlKey) { e.preventDefault(); if (!e.repeat) down(); } }}
      onKeyUp={(e) => { if (e.code === 'Space' || e.code === 'Enter') up(); }}
    >{children}</button>
  );
}

/** Shared behaviour of knobs and faders: arrows, wheel, double click, and drawing without React. */
function useSlide(id: string) {
  const app = useApp();
  useDesk();
  const control = app.controls.get(id);
  const element = useRef<HTMLDivElement>(null);
  const shown = useRef(-1);
  useFrame(() => {
    const el = element.current;
    if (!el) return;
    const v = control.get();
    if (Math.abs(v - shown.current) < 0.0002) return;
    shown.current = v;
    el.style.setProperty('--v', v.toFixed(4));
    el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  });
  const move = (v: number): void => control.set(clamp(v, 0, 1));
  const common = {
    ref: element, role: 'slider', tabIndex: 0, 'data-control': id, 'aria-label': control.label, 'aria-valuemin': 0, 'aria-valuemax': 100,
    onDoubleClick: () => control.set(control.rest),
    onWheel: (e: WheelEvent) => move(control.get() + (e.deltaY < 0 ? 1 : -1) * control.step * (e.shiftKey ? 0.25 : 1)),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey) return;
      const step = control.step * (e.shiftKey ? 0.25 : 1);
      const moves: Record<string, () => void> = {
        ArrowUp: () => move(control.get() + step), ArrowRight: () => move(control.get() + step), ArrowDown: () => move(control.get() - step), ArrowLeft: () => move(control.get() - step),
        PageUp: () => move(control.get() + step * 5), PageDown: () => move(control.get() - step * 5), Home: () => move(0), End: () => move(1), Delete: () => control.set(control.rest), Backspace: () => control.set(control.rest),
      };
      const act = moves[e.code];
      if (act) { e.preventDefault(); act(); }
    },
  };
  return { app, control, move, common };
}

export const Knob = memo(function Knob({ id, name }: { id: string; name?: string }) {
  const { app, control, move, common } = useSlide(id);
  const drag = useRef<{ y: number; v: number } | null>(null);
  const title = useTitle(id);
  if (!app.controls.visible(id)) return null;
  return (
    <div className="knob">
      <div
        {...common} className="knob-cap" title={`${title}. Drag up or down, Shift for fine, double-click resets.`}
        onPointerDown={(e: PointerEvent<HTMLDivElement>) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, v: control.get() }; }}
        onPointerMove={(e: PointerEvent<HTMLDivElement>) => {
          if (!drag.current) return;
          const v = drag.current.v + ((drag.current.y - e.clientY) / 150) * (e.shiftKey ? 0.2 : 1);
          drag.current = { y: e.clientY, v: clamp(v, 0, 1) };
          // The middle has a notch, like the real thing.
          move(control.rest === 0.5 && Math.abs(v - 0.5) < 0.012 && !e.shiftKey ? 0.5 : v);
        }}
        onPointerUp={() => { drag.current = null; }}
      ><i /></div>
      <span className="knob-name">{name ?? control.label}</span>
    </div>
  );
});

interface FaderProps { id: string; across?: boolean; name?: string; className?: string; detent?: boolean }

/** A fader jumps to a click on its track and follows a drag. */
export const Fader = memo(function Fader({ id, across = false, name, className = '', detent = false }: FaderProps) {
  const { app, control, move, common } = useSlide(id);
  const dragging = useRef<{ offset: number } | null>(null);
  const title = useTitle(id);
  if (!app.controls.visible(id)) return null;
  // Tempo is the only fader where down means more, so its scale runs the other way.
  const inverted = id.endsWith('.pitch');
  const at = (e: PointerEvent<HTMLDivElement>): number => {
    const box = e.currentTarget.getBoundingClientRect();
    const cap = 22;
    const v = across ? (e.clientX - box.left - cap / 2) / (box.width - cap) : (e.clientY - box.top - cap / 2) / (box.height - cap);
    return across || inverted ? v : 1 - v;
  };
  return (
    <div className={`fader ${across ? 'across' : ''} ${inverted ? 'inverted' : ''} ${detent ? 'detent' : ''} ${className}`}>
      <div
        {...common} className="fader-track" title={title}
        onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const onCap = (e.target as HTMLElement).tagName === 'I';
          dragging.current = { offset: onCap ? control.get() - at(e) : 0 };
          if (!onCap) move(at(e));
        }}
        onPointerMove={(e: PointerEvent<HTMLDivElement>) => { if (dragging.current) move(at(e) + dragging.current.offset); }}
        onPointerUp={() => { dragging.current = null; }}
      ><b /><i /></div>
      {name && <span className="knob-name">{name}</span>}
    </div>
  );
});

/** Lean on the rim to nudge. With Vinyl on, the middle is the record itself. */
export function Jog({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef(new JogPainter(deck));
  const hand = useRef<{ angle: number; time: number; scratch: boolean; speed: number; moved: number } | null>(null);
  const { engine } = desk;
  useFrame((now) => {
    if (!canvas.current) return;
    const { ctx, width, ratio } = fit(canvas.current);
    painter.current.paint(ctx, width, ratio, engine);
    const h = hand.current;
    // A hand that rests on the record holds it still.
    if (h && now - h.moved > 40) { h.speed *= 0.6; if (h.scratch) engine.scratch(deck, Math.abs(h.speed) < 0.02 ? 0 : h.speed); else if (engine.decks[deck].playing) engine.nudge(deck, 0); }
  });
  if (!desk.can('jog')) return null;
  const angleOf = (e: PointerEvent<HTMLCanvasElement>): { angle: number; radius: number } => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2;
    return { angle: Math.atan2(y, x), radius: Math.hypot(x, y) / box.width };
  };
  const end = (): void => {
    if (!hand.current) return;
    if (hand.current.scratch) engine.scratchEnd(deck); else engine.nudge(deck, 0);
    hand.current = null;
  };
  return (
    <div className="jog-box"><canvas
      ref={canvas} className="jog" data-control={`${deck + 1}.jog`} tabIndex={0} role="slider" aria-label={`Jog wheel of deck ${deck + 1}`} aria-valuenow={0}
      title={desk.engine.decks[deck].vinyl ? 'Rim: nudge. Middle: scratch. Wheel: gentle nudge.' : 'Drag around or use the wheel to nudge.'}
      onPointerDown={(e) => {
        const { angle, radius } = angleOf(e);
        if (e.button !== 0 || radius > 0.5) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const scratch = engine.decks[deck].vinyl && radius < 0.41;
        desk.activeDeck = deck;
        hand.current = { angle, time: e.timeStamp, scratch, speed: 0, moved: performance.now() };
        if (scratch) engine.scratch(deck, 0);
      }}
      onPointerMove={(e) => {
        const h = hand.current;
        if (!h) return;
        const { angle } = angleOf(e);
        const dt = (e.timeStamp - h.time) / 1000;
        if (dt < 0.004) return;
        let turn = angle - h.angle;
        if (turn > Math.PI) turn -= Math.PI * 2; else if (turn < -Math.PI) turn += Math.PI * 2;
        // One full turn is 1.8 seconds of music.
        const speed = ((turn / (Math.PI * 2)) * 1.8) / dt;
        Object.assign(h, { angle, time: e.timeStamp, speed, moved: performance.now() });
        if (h.scratch) engine.scratch(deck, clamp(speed, -12, 12));
        else if (engine.decks[deck].playing) engine.nudge(deck, clamp(speed * 1.5, -3, 3));
        else engine.slide(deck, (turn / (Math.PI * 2)) * 1.8);
      }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onWheel={(e) => engine.slide(deck, (e.deltaY < 0 ? 1 : -1) * 0.004)}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey) return;
        const way = e.code === 'ArrowRight' || e.code === 'ArrowUp' ? 1 : e.code === 'ArrowLeft' || e.code === 'ArrowDown' ? -1 : 0;
        if (way) { e.preventDefault(); engine.slide(deck, way * 0.004); }
      }}
    /></div>
  );
}

/** Text that follows the music. It is written straight into the page, and only when it changes. */
export function Live({ read, className, label }: { read: () => string; className?: string; label?: string }): ReactNode {
  const element = useRef<HTMLSpanElement>(null);
  const shown = useRef('');
  useFrame(() => {
    const text = read();
    if (element.current && text !== shown.current) { shown.current = text; element.current.textContent = text; }
  });
  return <span ref={element} className={className} aria-label={label} />;
}

/**
 * A bar for something that takes a moment. It fills up when it is known how much is done. Before that, and where nobody can know, a piece of it
 * moves from side to side, so that no number is made up.
 */
export function Loading({ label, done = 0, total = 0 }: { label: string; done?: number; total?: number }): ReactNode {
  const percent = total > 0 && done > 0 ? Math.floor((Math.min(done, total) / total) * 100) : null;
  return (
    <span className="loading">
      <span className={`loading-bar ${percent === null ? 'moving' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} {...(percent === null ? {} : { 'aria-valuenow': percent })}><i style={percent === null ? undefined : { width: `${percent}%` }} /></span>
      {percent !== null && <b>{percent}%</b>}
    </span>
  );
}
