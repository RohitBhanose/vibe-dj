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

/** Sends the room and the preview to the devices he picked. */
export class Outputs {
  private readonly preview = new Audio();
  problem: string | null = null;

  constructor(private readonly ctx: AudioContext, private readonly graph: AudioGraph) {}

  async apply(settings: Settings): Promise<string | null> {
    this.problem = null;
    try {
      const sink = this.ctx as AudioContext & { setSinkId(id: string): Promise<void>; sinkId: string };
      if (sink.sinkId !== settings.mainDevice) await sink.setSinkId(settings.mainDevice);
    } catch { this.problem = 'The main output is not connected, so the sound goes to the default device.'; }
    const stream = this.graph.previewStream?.stream;
    if (settings.output !== 'two' || !stream) { this.preview.pause(); this.preview.srcObject = null; return this.problem; }
    try {
      if (this.preview.srcObject !== stream) this.preview.srcObject = stream;
      await this.preview.setSinkId(settings.previewDevice);
      await this.preview.play();
    } catch { this.problem = 'The preview output is not connected. Choose another device in the settings.'; }
    return this.problem;
  }

  /** For the check that the second output is really running. */
  get previewRunning(): boolean { return !this.preview.paused && this.preview.srcObject !== null; }
}
