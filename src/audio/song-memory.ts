import { breathe } from '@/shared/breathe';
import { SONG_MEMORY } from '@/shared/tuning';
import type { AudioPart, Samples } from '@/shared/types';

/** The memory of these channels, each piece once. */
export const buffersOf = (parts: AudioPart[]): ArrayBuffer[] => [...new Set(parts.flatMap((part) => part.channels.map((c) => c.buffer as ArrayBuffer)))];

/**
 * Memory of songs that have left the decks, kept for the next ones. A song is about 90 MB, and a thread that lets go of that
 * much stands still for up to 30 ms. The audio thread must never do so, so it gives each song back and it is used again.
 */
export class SongMemory {
  private free: ArrayBuffer[] = [];

  get kept(): number { return this.free.length; }

  give(buffers: ArrayBuffer[]): void {
    this.free.push(...buffers.filter((b) => b.byteLength > 0));
    // The newest fit best, because a listener stays with one kind of song. The rest is let go of here, where nothing is heard.
    if (this.free.length > SONG_MEMORY.pieces) this.free.splice(0, this.free.length - SONG_MEMORY.pieces);
  }

  /** The tightest piece that is large enough and not far too large, or a new one. */
  private take(bytes: number): ArrayBuffer {
    let best = -1;
    this.free.forEach((b, i) => { if (b.byteLength >= bytes && b.byteLength <= bytes * SONG_MEMORY.waste && (best < 0 || b.byteLength < this.free[best]!.byteLength)) best = i; });
    return best < 0 ? new ArrayBuffer(bytes) : this.free.splice(best, 1)[0]!;
  }

  private room(from: Samples): Samples {
    const buffer = this.take(from.byteLength);
    return from instanceof Int16Array ? new Int16Array(buffer, 0, from.length) : new Float32Array(buffer, 0, from.length);
  }

  /** The same copy in small steps with a pause between them, so that the desk keeps moving meanwhile. */
  async copySlowly(parts: AudioPart[]): Promise<AudioPart[]> {
    const copies: AudioPart[] = [];
    for (const part of parts) {
      const channels: Samples[] = [];
      for (const from of part.channels) {
        const to = this.room(from);
        for (let at = 0; at < from.length; at += SONG_MEMORY.step) { to.set(from.subarray(at, at + SONG_MEMORY.step), at); await breathe(); }
        channels.push(to);
      }
      copies.push({ ...part, channels });
    }
    return copies;
  }

  /** A copy that can be handed to the audio thread. */
  copy(parts: AudioPart[]): AudioPart[] {
    return parts.map((part) => ({ ...part, channels: part.channels.map((from) => {
      const to = this.room(from);
      to.set(from);
      return to;
    }) }));
  }
}
