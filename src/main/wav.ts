import { closeSync, fstatSync, openSync, writeSync } from 'node:fs';

const HEADER = 44;

function header(dataBytes: number, sampleRate: number): Buffer {
  const h = Buffer.alloc(HEADER);
  h.write('RIFF', 0); h.writeUInt32LE(Math.min(0xffffffff, 36 + dataBytes), 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(Math.min(0xffffffff, dataBytes), 40);
  return h;
}

/** Closes a file that was cut off by a crash. Returns its length in seconds. */
export function repairWav(path: string, sampleRate: number): number {
  const fd = openSync(path, 'r+');
  try {
    const bytes = Math.max(0, fstatSync(fd).size - HEADER);
    writeSync(fd, header(bytes, sampleRate), 0, HEADER, 0);
    return bytes / (sampleRate * 4);
  } finally { closeSync(fd); }
}

/** Writes 16-bit stereo as it comes in. The header is refreshed often, so even a crash leaves a file that plays. */
export class WavWriter {
  private readonly fd: number;
  private bytes = 0;
  private sinceHeader = 0;

  constructor(readonly path: string, private readonly sampleRate: number) {
    this.fd = openSync(path, 'w');
    writeSync(this.fd, header(0, sampleRate));
  }

  append(pcm: Uint8Array): void {
    writeSync(this.fd, pcm, 0, pcm.length, HEADER + this.bytes);
    this.bytes += pcm.length;
    this.sinceHeader += pcm.length;
    if (this.sinceHeader > this.sampleRate * 4 * 10) this.refresh();
  }

  private refresh(): void {
    writeSync(this.fd, header(this.bytes, this.sampleRate), 0, HEADER, 0);
    this.sinceHeader = 0;
  }

  get seconds(): number { return this.bytes / (this.sampleRate * 4); }

  finish(): number {
    this.refresh();
    const size = fstatSync(this.fd).size;
    closeSync(this.fd);
    return (size - HEADER) / (this.sampleRate * 4);
  }
}
