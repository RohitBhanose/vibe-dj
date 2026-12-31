import { useEffect, useState, type ReactNode } from 'react';
import { medianOffset } from '@/lessons/calibrate';
import { useApp } from './app';

const CLICKS = 16;
const BEAT = 0.6;

type Run = { clicks: number[]; taps: number[] };

/** Measures how long the sound takes to reach the player's ear and finger, so that tap drills are fair on every device. */
export function Calibration({ onDone }: { onDone: () => void }): ReactNode {
  const app = useApp();
  const [run, setRun] = useState<Run | null>(null);
  const [count, setCount] = useState(0);
  const [result, setResult] = useState<number | 'none' | null>(null);

  const begin = async (): Promise<void> => {
    await app.ctx.resume();
    const start = app.engine.now() + 0.4;
    const clicks = Array.from({ length: CLICKS }, (_, i) => start + i * BEAT);
    for (const at of clicks) app.graph.clickLoud(at);
    setResult(null);
    setCount(0);
    setRun({ clicks, taps: [] });
  };

  useEffect(() => {
    if (!run) return undefined;
    app.onTap = (stamp) => { run.taps.push(app.engine.now() - (performance.now() - stamp) / 1000); setCount(run.taps.length); };
    const timer = setTimeout(() => {
      const offset = medianOffset(run.clicks, run.taps, BEAT);
      setRun(null);
      if (offset === null) { setResult('none'); return; }
      const ms = Math.round(offset * 1000);
      setResult(ms);
      void app.saveSettings({ latency: { ...app.settings.latency, [app.latencyKey]: ms } });
    }, Math.max(0, (run.clicks[CLICKS - 1]! - app.engine.now() + 0.6) * 1000));
    return () => { clearTimeout(timer); app.onTap = null; };
  }, [app, run]);

  if (typeof result === 'number') {
    return (
      <>
        <h2>Tuned</h2>
        <p role="status">{result <= 0 ? 'You tap right with the sound.' : `On this device, ${result} ms pass between the sound and your tap.`} Every tap drill now allows for it.</p>
        {result > 150 && <p className="quiet">That is a lot, as with Bluetooth. Wired earphones make beatmatching much easier.</p>}
        <div className="card-row"><button type="button" className="main" autoFocus onClick={onDone}>Good</button><button type="button" className="plain" onClick={() => { void begin(); }}>Do it again</button></div>
      </>
    );
  }
  return (
    <>
      <h2>Tune the tapping</h2>
      <p>{result === 'none' ? 'Too few taps were near a click. Try once more, one tap for every click.' : 'You will hear 16 clicks. Tap Space together with each one, by ear.'}</p>
      {run ? <p className="call" role="status">{count === 0 ? 'Tap along' : count === 1 ? '1 tap' : `${count} taps`}</p>
        : <div className="card-row"><button type="button" className="main" autoFocus onClick={() => { void begin(); }}>Play the clicks</button><button type="button" className="plain" onClick={onDone}>Not now</button></div>}
    </>
  );
}
