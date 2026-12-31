import type { AudioGraph } from '@/audio/graph';
import type { Settings } from '@/shared/model';

export interface Device { id: string; name: string; bluetooth: boolean }

const BLUETOOTH = /bluetooth|airpods|buds|hands-free|wireless|\bbt\b/i;

/** Sound devices by name. Windows lists its default and communication devices twice, so those copies are left out. */
export async function outputs(): Promise<Device[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
    .map((d) => ({ id: d.deviceId, name: d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '') || 'Sound device', bluetooth: BLUETOOTH.test(d.label) }));
}

type Sink = AudioContext & { setSinkId(id: string | { type: 'none' }): Promise<void>; sinkId: string };

const LOOK_MS = 500;
/** So many looks in a row without a move of the sound clock, and it has stopped. */
const STOPPED = 3;

/** Sends the room and the preview to the devices the player picked. */
export class Outputs {
  private readonly preview = new Audio();
  private readonly sink: Sink;
  problem: string | null = null;
  /** The sound comes out of the default device, by choice or because the chosen one is not there. */
  onDefault = true;

  constructor(ctx: AudioContext, private readonly graph: AudioGraph) { this.sink = ctx as Sink; }

  async apply(settings: Settings): Promise<string | null> {
    this.problem = null;
    const { sink } = this;
    // A device that was pulled out keeps its place in the sound engine, so ask Windows what is really there.
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const there = settings.mainDevice === '' || all.some((d) => d.kind === 'audiooutput' && d.deviceId === settings.mainDevice);
    try {
      if (!there) throw new Error('Not connected');
      if (sink.sinkId !== settings.mainDevice) await sink.setSinkId(settings.mainDevice);
      this.onDefault = settings.mainDevice === '';
    } catch {
      this.problem = 'The main output is not connected, so the sound goes to the default device.';
      this.onDefault = true;
      if (sink.sinkId !== '') await sink.setSinkId('').catch(() => undefined);
    }
    const stream = this.graph.previewStream?.stream;
    if (settings.output !== 'two' || !stream) { this.preview.pause(); this.preview.srcObject = null; return this.problem; }
    try {
      if (this.preview.srcObject !== stream) this.preview.srcObject = stream;
      await this.preview.setSinkId(settings.previewDevice);
      await this.preview.play();
    } catch { this.problem = 'The preview output is not connected. Choose another device in the settings.'; }
    return this.problem;
  }

  /**
   * Devices come and go while the app is open. All music runs on the clock of the main device, so when that one is pulled
   * out the clock stops and Play does nothing. The sound then moves to the default device, and back when the chosen one returns.
   */
  watch(settings: () => Settings, tell: (text: string, tone: 'warn' | 'good') => void): void {
    const { sink } = this;
    const look = async (): Promise<void> => {
      const before = this.problem;
      const now = await this.apply(settings());
      if (now && now !== before) tell(now, 'warn');
      if (!now && before) tell('Your sound device is connected again.', 'good');
      if (sink.state !== 'running') void sink.resume();
    };
    let wait: ReturnType<typeof setTimeout> | undefined;
    // Windows reports one plug as several changes.
    navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(wait); wait = setTimeout(() => { void look(); }, 300); });

    let last = -1, still = 0;
    setInterval(() => {
      still = sink.currentTime === last ? still + 1 : 0;
      last = sink.currentTime;
      if (still === 0 || still % STOPPED !== 0) return;
      // First the gentle way. If the clock still stands, let go of the device and take it again.
      if (still === STOPPED) { void look(); return; }
      void sink.setSinkId({ type: 'none' }).catch(() => undefined).then(look);
    }, LOOK_MS);
  }

  /** For the check that the second output is really running. */
  get previewRunning(): boolean { return !this.preview.paused && this.preview.srcObject !== null; }
}
