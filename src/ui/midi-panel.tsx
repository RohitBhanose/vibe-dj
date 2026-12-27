import { useEffect, useReducer, useState, type ReactNode } from 'react';
import type { Control } from '@/desk/controls';
import type { MidiBinding } from '@/shared/model';
import { useApp } from './app';

const where = (b: MidiBinding): string => `${(b.status & 0xf0) === 0x90 ? 'Note' : 'Control'} ${b.data}, channel ${(b.status & 0x0f) + 1}`;
/** Editors and lists are for the mouse. Hardware is for the desk. */
const forHardware = (c: Control): boolean => !/^(grid|pad|keys|midi|plan)-/.test(c.id);

/** Choose a control, move the hardware, done. */
export function MidiPanel(): ReactNode {
  const app = useApp();
  const { midi, controls } = app;
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => { midi.onChange = draw; void midi.connect(); return () => { midi.onChange = () => undefined; for (const device of midi.devices.values()) device.learn(null); }; }, [midi]);
  const names = [...midi.devices.keys()];
  const name = chosen && names.includes(chosen) ? chosen : names[0];
  const device = name ? midi.devices.get(name) : undefined;
  const all = [...controls.map.values()].filter(forHardware);
  const groups: [string, Control[]][] = [['Deck 1', all.filter((c) => c.deck === 0)], ['Mixer', all.filter((c) => c.deck === null)], ['Deck 2', all.filter((c) => c.deck === 1)]];
  return (
    <div className="midi">
      <p className="quiet">No real controller has been tested with VIBE DJ yet, only a simulated one. Knobs, faders, buttons and jog wheels that send standard MIDI should work.</p>
      {midi.state === 'refused' && <p className="error">Windows did not allow access to MIDI devices. Unplug the controller, plug it in again and reopen this page.</p>}
      {midi.state === 'ready' && !device && <p>No controller is connected. Plug one in, and it appears here by itself.</p>}
      {device && name && (
        <>
          <div className="midi-head">
            <label>Controller {names.length > 1 ? <select value={name} onChange={(e) => setChosen(e.target.value)}>{names.map((n) => <option key={n}>{n}</option>)}</select> : <strong>{name}</strong>}</label>
            <span className="asking" role="status">{device.learning ? `Now move the control for ${controls.get(device.learning).label}${controls.get(device.learning).deck === null ? '' : `, deck ${controls.get(device.learning).deck! + 1}`}` : device.profile.bindings.length === 0 ? 'Click a control below, then move it on your controller.' : `${device.profile.bindings.length} controls connected`}</span>
            {midi.last?.device === name && <span className="quiet">Last message: {midi.last.text}</span>}
            {device.profile.bindings.length > 0 && <button type="button" className="plain" onClick={() => midi.forgetAll(name)}>Forget all</button>}
          </div>
          <div className="midi-groups">
            {groups.map(([title, list]) => (
              <section key={title}><h3>{title}</h3>
                <div>
                  {list.map((c) => {
                    const bound = device.profile.bindings.find((b) => b.control === c.id);
                    return (
                      <span key={c.id} className={`midi-control ${bound ? 'bound' : ''} ${device.learning === c.id ? 'waiting' : ''}`}>
                        <button type="button" data-midi={c.id} title={bound ? where(bound) : 'Not connected'} onClick={() => midi.learn(name, device.learning === c.id ? null : c.id)}>{c.label}</button>
                        {bound && <button type="button" aria-label={`Forget ${c.label}`} onClick={() => midi.forget(name, c.id)}>×</button>}
                      </span>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
