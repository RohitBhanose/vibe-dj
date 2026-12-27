export interface Drive { songs: string[]; beats: number; between: number }

/** Plays songs one after the other through the same controls he uses. Runs inside the page, so it needs everything inside itself. */
export const drive = async ({ songs, beats, between }: Drive): Promise<void> => {
  const { app } = window;
  const { engine, desk, controls } = app;
  const until = (ok: () => boolean): Promise<void> => new Promise((done) => { const t = setInterval(() => { if (ok()) { clearInterval(t); done(); } }, 4); });
  const glide = (id: string, to: number, seconds: number): Promise<void> => {
    const c = controls.get(id), from = c.get(), start = engine.now();
    return until(() => { const p = Math.min(1, (engine.now() - start) / seconds); c.set(from + (to - from) * p); return p >= 1; });
  };
  await desk.load(0, `practice-${songs[0]!}`);
  engine.setCrossfader(0);
  controls.get('1.play').down();
  let from: 0 | 1 = 0;
  for (const slug of songs.slice(1)) {
    const room: 0 | 1 = from;
    const to: 0 | 1 = room === 0 ? 1 : 0;
    await desk.load(to, `practice-${slug}`, { force: true });
    controls.get(`${to + 1}.sync`).down();
    const start = engine.now();
    await until(() => engine.now() - start > between);
    const line = Math.ceil((engine.beat(room)! + 2) / 16) * 16;
    await until(() => engine.beat(room)! >= line - 0.03);
    controls.get(`${to + 1}.play`).down();
    await glide('crossfader', 0.5, 1);
    const open = engine.beat(room)!;
    await until(() => engine.beat(room)! >= open + beats);
    await glide('crossfader', to, 1.5);
    await until(() => !app.judge.running);
    from = to;
  }
};
