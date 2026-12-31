import type { Controls } from '@/desk/controls';
import type { Desk } from '@/desk/desk';
import { Midi } from '@/script/midi';
import type { MidiProfile } from '@/shared/model';

/** Finds the MIDI hardware that is plugged in and connects each device to its profile. */
export class MidiLink {
  /** By device name, because that is what stays the same from one evening to the next. */
  readonly devices = new Map<string, Midi>();
  state: 'off' | 'asking' | 'ready' | 'refused' = 'off';
  onChange: () => void = () => undefined;
  /** The last thing that came in, so that the player can see that the cable works. */
  last: { device: string; text: string } | null = null;
  private access: MIDIAccess | null = null;

  constructor(private readonly controls: Controls, private readonly desk: Desk) {}

  async connect(): Promise<void> {
    if (this.state === 'asking' || this.state === 'ready') return;
    this.state = 'asking';
    this.onChange();
    try {
      this.access = await navigator.requestMIDIAccess();
      this.access.onstatechange = () => this.look();
      this.state = 'ready';
      this.look();
    } catch {
      this.state = 'refused';
      this.onChange();
    }
  }

  private look(): void {
    const seen = new Set<string>();
    for (const input of this.access?.inputs.values() ?? []) {
      if (input.state === 'disconnected') continue;
      const name = input.name ?? 'MIDI device';
      seen.add(name);
      if (!this.devices.has(name)) this.devices.set(name, this.device(name));
      input.onmidimessage = (event) => { if (event.data) this.message(name, event.data); };
    }
    for (const name of this.devices.keys()) if (!seen.has(name)) this.devices.delete(name);
    this.onChange();
  }

  private device(name: string): Midi {
    const midi = new Midi(this.controls, name, this.desk.settings.midi.find((p) => p.device === name));
    midi.onLearned = () => { this.keep(midi.profile); };
    return midi;
  }

  private keep(profile: MidiProfile): void {
    this.desk.change({ midi: [...this.desk.settings.midi.filter((p) => p.device !== profile.device), profile] });
    this.onChange();
  }

  message(name: string, data: ArrayLike<number>): void {
    // Clock and other system messages arrive all the time and mean nothing here.
    if ((data[0] ?? 0) >= 0xf0) return;
    this.last = { device: name, text: Array.from(data, (n) => String(n)).join(' ') };
    this.devices.get(name)?.message(data);
    this.onChange();
  }

  learn(name: string, control: string | null): void { this.devices.get(name)?.learn(control); this.onChange(); }
  forget(name: string, control: string): void { const midi = this.devices.get(name); if (midi) { midi.forget(control); this.keep(midi.profile); } }
  forgetAll(name: string): void { const midi = this.devices.get(name); if (midi) { midi.profile = { device: name, bindings: [] }; this.keep(midi.profile); } }
}
