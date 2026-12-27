import { useState, type DragEvent, type ReactNode } from 'react';
import { useApp, useLibrary } from './app';

/** Brings his own files in, from the desk or from the settings. */
export function ImportPanel(): ReactNode {
  const app = useApp();
  useLibrary();
  const [result, setResult] = useState<{ added: number; problems: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const bring = async (paths: string[]): Promise<void> => {
    if (paths.length === 0) return;
    setBusy(true);
    setResult(null);
    try { setResult(await app.importSongs(paths)); } finally { setBusy(false); }
  };
  const drop = (e: DragEvent): void => { e.preventDefault(); void bring([...e.dataTransfer.files].map((f) => app.bridge.pathOf(f)).filter(Boolean)); };
  return (
    <div className="sheet" role="dialog" aria-label="Add songs" onKeyDown={(e) => { if (e.code === 'Escape' && !busy) app.openImport(false); }}>
      <div className="sheet-card import" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
        <h2>Add your songs</h2>
        <p>Choose files or a whole folder, or drop them here. MP3, WAV, FLAC, M4A, AAC and OGG work. Your files stay where they are.</p>
        <p className="quiet">Downloads from Spotify, Apple Music, JioSaavn and other streaming apps are locked, so no DJ program can load them. Use songs you own as files.</p>
        {busy && <p role="status">{app.library.busy ? `${app.library.busy.label}, ${app.library.busy.done} of ${app.library.busy.total}` : 'Working'}</p>}
        {result && <p role="status" className="result">{result.added === 0 ? 'No new songs were added.' : result.added === 1 ? 'One song added.' : `${result.added} songs added.`}</p>}
        {result && result.problems.length > 0 && <ul className="problems">{result.problems.slice(0, 40).map((p, i) => <li key={i}>{p}</li>)}</ul>}
        <div className="row">
          <button type="button" className="main" autoFocus disabled={busy} onClick={() => { void app.bridge.call('pickFiles').then(bring); }}>Choose files</button>
          <button type="button" className="soft" disabled={busy} onClick={() => { void app.bridge.call('pickFolder').then(bring); }}>Choose a folder</button>
          <button type="button" className="plain" disabled={busy} onClick={() => app.openImport(false)}>Close</button>
        </div>
      </div>
    </div>
  );
}
