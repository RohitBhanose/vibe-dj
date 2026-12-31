import { useEffect, useState, type ReactNode } from 'react';

/** The whole screen for the app, or back to a window. The Escape key leaves it as well. */
export function toggleFullScreen(): void {
  // Windows can refuse for a moment, for example while the window is still moving. The next press works.
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined);
}

/** In the top right corner of every page. */
export function FullScreenButton(): ReactNode {
  const [on, setOn] = useState(document.fullscreenElement !== null);
  useEffect(() => {
    const look = (): void => setOn(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', look);
    return () => document.removeEventListener('fullscreenchange', look);
  }, []);
  return (
    <button type="button" className="full-screen" aria-label="Full screen" aria-pressed={on} title={on ? 'Back to a window (F11 or Escape)' : 'Full screen (F11)'} onClick={toggleFullScreen}>
      <svg viewBox="0 0 16 16" aria-hidden><path d={on ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'} /></svg>
    </button>
  );
}
