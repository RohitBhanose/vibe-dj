import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, AppContext } from './app';
import { Shell } from './shell';

let starting: Promise<App> | null = null;

function Root(): ReactNode {
  const [app, setApp] = useState<App | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    starting ??= App.start(window.vibe);
    starting.then((ready) => { (window as Window & { app?: App }).app = ready; setApp(ready); }, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  if (error) return <div className="opening"><h1>VIBE DJ could not start its sound</h1><p>{error}</p><p>Check that a sound device is connected, then open the app again.</p></div>;
  if (!app) return <div className="opening" role="status"><h1>VIBE DJ</h1></div>;
  return <AppContext.Provider value={app}><Shell /></AppContext.Provider>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><Root /></StrictMode>);
