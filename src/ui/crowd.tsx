import { useRef, type ReactNode } from 'react';
import { fit, useFrame } from '@/desk/frame';
import type { MixLog } from '@/judge/mix-log';
import { clamp } from '@/shared/music';
import { useApp } from './app';

interface Person { x: number; row: number; size: number; sway: number; arms: number; here: number; shade: number }

const still = window.matchMedia('(prefers-reduced-motion: reduce)');

/** The floor. It moves on the beat the room really hears, thins out when the music breaks, and jumps for a good mix. */
export function Crowd({ log }: { log: MixLog }): ReactNode {
  const app = useApp();
  const canvas = useRef<HTMLCanvasElement>(null);
  const people = useRef<Person[]>([]);
  useFrame(() => {
    if (!canvas.current) return;
    const { ctx, width, height } = fit(canvas.current);
    // On a low card the people keep their size, and only the room above them goes.
    const tall = Math.max(height, 84);
    const all = people.current;
    if (all.length === 0) {
      // A fixed scatter, so the same faces come back.
      let seed = 41;
      const next = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let i = 0; i < 46; i++) { const row = i < 12 ? 0 : i < 27 ? 1 : 2; all.push({ x: next(), row, size: 0.85 + next() * 0.3, sway: next() * Math.PI * 2, arms: next(), here: 0, shade: next() }); }
      all.sort((a, b) => a.row - b.row);
    }
    const { engine, judge } = app;
    const room = judge.current;
    const beat = room !== null && engine.decks[room].playing ? engine.heardBeat(room) : null;
    const now = engine.now();
    const jumping = clamp(1 - (now - log.jumpAt) / 3, 0, 1);
    ctx.clearRect(0, 0, width, height);
    const silent = judge.silence() > 0.25;
    all.forEach((p, i) => {
      const wanted = (i * 7) % all.length < Math.round(all.length * clamp(0.12 + log.energy * 0.95, 0, 1)) ? 1 : 0;
      p.here += (wanted - p.here) * 0.02;
      if (p.here < 0.02) return;
      const phase = beat === null ? 0 : (beat % 1 + 1) % 1;
      const push = still.matches || silent ? 0 : Math.max(0, Math.sin(Math.PI * (1 - phase))) ** 1.5;
      const size = tall * (0.34 + p.row * 0.1) * p.size;
      const lift = push * size * (0.05 + log.energy * 0.09 + (still.matches ? 0 : jumping * 0.22));
      const lean = still.matches || beat === null ? 0 : Math.sin(Math.PI * (beat / 2) + p.sway) * size * 0.05 * (0.4 + log.energy);
      const x = p.x * width + lean;
      const y = height + size * (0.34 - p.row * 0.02) - lift + (1 - p.here) * size;
      const tone = 34 + p.row * 14 + Math.round(p.shade * 8);
      ctx.fillStyle = `rgb(${tone + 16}, ${tone + 7}, ${tone})`;
      const head = size * 0.13;
      const top = y - size;
      ctx.beginPath(); ctx.arc(x, top + head, head, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - size * 0.2, y); ctx.lineTo(x - size * 0.19, top + size * 0.42);
      ctx.quadraticCurveTo(x - size * 0.17, top + size * 0.29, x, top + size * 0.28);
      ctx.quadraticCurveTo(x + size * 0.17, top + size * 0.29, x + size * 0.19, top + size * 0.42);
      ctx.lineTo(x + size * 0.2, y); ctx.fill();
      if (p.arms < 0.2 + log.energy * 0.35 + jumping * 0.6) {
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = size * 0.075; ctx.lineCap = 'round';
        const up = size * (0.05 + push * 0.12);
        ctx.beginPath(); ctx.moveTo(x + size * 0.15, top + size * 0.38); ctx.lineTo(x + size * 0.27, top + size * 0.2 - up); ctx.lineTo(x + size * 0.21, top - up); ctx.stroke();
        if (p.arms < 0.12 + jumping * 0.5) { ctx.beginPath(); ctx.moveTo(x - size * 0.15, top + size * 0.38); ctx.lineTo(x - size * 0.28, top + size * 0.2 - up); ctx.lineTo(x - size * 0.2, top - up); ctx.stroke(); }
      }
    });
  });
  return <canvas ref={canvas} className="crowd" role="img" aria-label="The crowd" />;
}
