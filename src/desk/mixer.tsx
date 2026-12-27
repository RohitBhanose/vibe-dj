import { useRef, type CSSProperties, type ReactNode } from 'react';
import type { DeckId } from '@/shared/types';
import { useApp, useDesk } from '@/ui/app';
import { COLORS, paintMeter } from './draw';
import { fit, useFrame } from './frame';
import { Fader, Knob, On, Press } from './widgets';

/** A level meter. Channel 0 and 1 are the decks before their fader, 2 is what leaves the desk. */
export function Meter({ channel, across = false }: { channel: 0 | 1 | 2; across?: boolean }): ReactNode {
  const app = useApp();
  const canvas = useRef<HTMLCanvasElement>(null);
  const level = useRef({ now: 0, hold: 0 });
  useFrame(() => {
    if (!canvas.current) return;
    const { ctx, width, height } = fit(canvas.current);
    const m = level.current;
    const fresh = app.engine.now() - app.meter.time < 0.25 ? app.meter.peaks[channel] ?? 0 : 0;
    m.now = Math.max(fresh, m.now * 0.9);
    m.hold = Math.max(fresh, m.hold * 0.992);
    paintMeter(ctx, width, height, m.now, m.hold, channel === 2 ? COLORS.dim : COLORS.deck[channel], across);
  });
  return <span className={`meter ${across ? 'across' : ''}`} aria-hidden><canvas ref={canvas} /></span>;
}

const OUTPUT_NAMES = { split: 'Split', speakers: 'Speakers', two: 'Two outputs' } as const;

function Channel({ deck }: { deck: DeckId }): ReactNode {
  const desk = useDesk();
  const n = deck + 1;
  return (
    <div className={`channel channel-${n}`} style={{ '--deck': `var(--deck-${n})` } as CSSProperties}>
      {desk.can('gain') && (
        <div className="knobs">
          <Knob id={`${n}.gain`} /><Knob id={`${n}.high`} /><Knob id={`${n}.mid`} /><Knob id={`${n}.low`} /><Knob id={`${n}.filter`} />
        </div>
      )}
      <div className="throw">
        <On gear="pfl"><Press id={`${n}.pfl`} className="small">PFL</Press></On>
        <div className="throw-row">
          <On gear="meters"><Meter channel={deck} /></On>
          <Fader id={`${n}.volume`} name={desk.can('gain') ? undefined : 'Volume'} />
        </div>
      </div>
    </div>
  );
}

export function Mixer(): ReactNode {
  const desk = useDesk();
  const { engine } = desk;
  return (
    <section className={`mixer ${desk.can('gain') ? '' : 'simple'}`} aria-label="Mixer">
      <div className="channels"><Channel deck={0} /><Channel deck={1} /></div>
      <div className="cross">
        <On gear="curve"><Press id="curve" className="small switch" lit={engine.curve === 'scratch'}>{engine.curve === 'scratch' ? 'Scratch' : 'Smooth'}</Press></On>
        <Fader id="crossfader" across detent name={desk.can('gain') ? undefined : 'Crossfader'} />
      </div>
      {(desk.can('master') || desk.can('output')) && (
        <div className="mixer-foot">
          <Knob id="master" />
          <Knob id="preview" />
          <div className="mixer-switches">
            <On gear="output"><Press id="output" lit={false}>{OUTPUT_NAMES[engine.output]}</Press></On>
            <On gear="limiter"><Press id="limiter" className="switch">Limiter</Press></On>
            <On gear="quantize"><Press id="quantize" className="switch">Quantize</Press></On>
          </div>
        </div>
      )}
    </section>
  );
}
