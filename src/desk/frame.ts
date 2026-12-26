import { useEffect, useRef } from 'react';

type Paint = (now: number) => void;

/** The only animation loop of the app. Waveforms, meters, wheels and knob positions are all drawn from here. */
class Frames {
  private readonly paints = new Set<Paint>();
  private running = false;
  /** Time between the last frames in ms, for the frame rate check. */
  readonly gaps = new Float32Array(600);
  count = 0;
  private last = 0;

  add(paint: Paint): () => void {
    this.paints.add(paint);
    if (!this.running) { this.running = true; requestAnimationFrame(this.step); }
    return () => { this.paints.delete(paint); };
  }

  private readonly step = (now: number): void => {
    if (this.paints.size === 0) { this.running = false; this.last = 0; return; }
    if (this.last) this.gaps[this.count++ % this.gaps.length] = now - this.last;
    this.last = now;
    for (const paint of this.paints) paint(now);
    requestAnimationFrame(this.step);
  };

  /** Frames per second over the last frames. */
  rate(): number {
    const n = Math.min(this.count, this.gaps.length);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += this.gaps[i]!;
    return n === 0 ? 0 : (1000 * n) / sum;
  }
}

export const frames = new Frames();

/** Run something on every frame while a component is on screen. It must not set React state on every frame. */
export function useFrame(paint: Paint): void {
  const latest = useRef(paint);
  useEffect(() => { latest.current = paint; });
  useEffect(() => frames.add((now) => latest.current(now)), []);
}

/** A canvas that always matches its size on screen, sharp on every display. */
export function fit(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; width: number; height: number; ratio: number; resized: boolean } {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
  const resized = canvas.width !== w || canvas.height !== h;
  if (resized) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { ctx, width, height, ratio, resized };
}
