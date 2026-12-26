import { expect, test } from 'vitest';
import { analyse, mixdown } from '@/analysis';
import { compose } from '@/pack/compose';
import { songBySlug } from '@/pack/songs-lookup';
import { beatAt, mod } from '@/shared/music';

/** Composes a practice track and checks that the analysis finds what the generator wrote. */
export function checkSong(slug: string): void {
  test(`B1 ${slug}: tempo, beat, bar start, no drift`, () => {
    const song = songBySlug(slug)!;
    const piece = compose(song);
    const { left, right } = mixdown(piece.audio);
    const { analysis, waveform } = analyse(left, right, 44100, song.beatsPerBar);
    expect(Math.abs(analysis.grid.bpm - song.bpm)).toBeLessThan(0.05);
    const beat = beatAt(piece.grid, analysis.grid.anchors[0]!.time);
    expect(Math.abs(beat - Math.round(beat)) * (60000 / song.bpm)).toBeLessThan(10);
    expect(mod(Math.round(beat), song.beatsPerBar)).toBe(0);
    expect(analysis.drifts).toBe(false);
    expect(analysis.key).toMatch(/^(1[0-2]|[1-9])[AB]$/);
    expect(analysis.peak).toBeLessThan(0.65);
    expect(waveform.bands.length).toBe(Math.ceil(left.length / 128) * 3);
  });
}
