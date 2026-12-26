import type { Control, Controls } from '@/desk/controls';
import type { MidiBinding, MidiProfile } from '@/shared/model';

export interface MidiEventLike { status: number; data1: number; data2: number }

/** Relative encoders send either 1/127 or 65/63 around a centre of 64. */
export const encoderSteps = (value: number, centred: boolean): number => (centred ? value - 64 : value < 64 ? value : value - 128);

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const CONTROL = 0xb0;

/** Turns messages of a DJ controller into movements on the desk, with profiles learned by moving things. */
export class Midi {
  profile: MidiProfile;
  /** The control that waits for its hardware. */
  learning: string | null = null;
  onLearned: (binding: MidiBinding) => void = () => undefined;
  private readonly recent: MidiEventLike[] = [];

  constructor(private readonly controls: Controls, device: string, known?: MidiProfile) {
    this.profile = known ? { ...known, bindings: [...known.bindings] } : { device, bindings: [] };
  }

  learn(control: string | null): void { this.learning = control; this.recent.length = 0; }

  forget(control: string): void { this.profile = { ...this.profile, bindings: this.profile.bindings.filter((b) => b.control !== control) }; }

  message(bytes: ArrayLike<number>): void {
    const event = { status: bytes[0] ?? 0, data1: bytes[1] ?? 0, data2: bytes[2] ?? 0 };
    const type = event.status & 0xf0;
    if (type !== NOTE_ON && type !== NOTE_OFF && type !== CONTROL) return;
    if (this.learning) this.teach(event, type);
    else this.play(event, type);
  }

  private teach(event: MidiEventLike, type: number): void {
    const control = this.controls.get(this.learning!);
    let kind: MidiBinding['kind'];
    if (type === CONTROL) {
      // One turn of a jog sends the same few values around 0 or 64. A knob walks through many different ones.
      this.recent.push(event);
      const same = this.recent.filter((e) => e.status === event.status && e.data1 === event.data1);
      if (control.kind === 'wheel') { if (same.length < 2) return; kind = 'jog'; } else if (control.kind === 'slide') { if (same.length < 3) return; kind = 'knob'; } else kind = 'button';
    } else {
      if (type === NOTE_OFF || event.data2 === 0 || control.kind === 'slide' || control.kind === 'wheel') return;
      kind = 'button';
    }
    const status = type === NOTE_OFF ? event.status + 0x10 : event.status;
    const binding: MidiBinding = { control: control.id, kind, status, data: event.data1 };
    const bindings = this.profile.bindings.filter((b) => b.control !== control.id && !(b.status === status && b.data === event.data1));
    this.profile = { ...this.profile, bindings: [...bindings, binding] };
    this.learning = null;
    this.onLearned(binding);
  }

  private play(event: MidiEventLike, type: number): void {
    const status = type === NOTE_OFF ? event.status + 0x10 : event.status;
    const binding = this.profile.bindings.find((b) => b.status === status && b.data === event.data1);
    if (!binding || !this.controls.visible(binding.control)) return;
    this.move(this.controls.get(binding.control), binding, event, type);
  }

  private move(control: Control, binding: MidiBinding, event: MidiEventLike, type: number): void {
    if (binding.kind === 'knob') control.set(event.data2 === 64 ? 0.5 : event.data2 / 127);
    else if (binding.kind === 'jog') control.turn(encoderSteps(event.data2, event.data2 > 32 && event.data2 < 96));
    else if (type === NOTE_OFF || event.data2 === 0) control.up();
    else control.down();
  }
}
