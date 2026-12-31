import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import { unfit, type Library } from '@/desk/library';
import { Loading } from '@/desk/widgets';
import { OWN } from '@/shared/tuning';
import { useApp, useLibrary } from './app';

/** How many of the player's songs the drills can use, and what keeps the others out. */
export function InDrills({ library }: { library: Library }): ReactNode {
  const own = [...library.tracks.values()].filter((t) => !t.source.startsWith('practice:'));
  const out = own.flatMap((t) => { const reason = unfit(t); return reason ? [`${t.title}: ${reason}`] : []; });
  const { length } = library.usable;
  return (
    <>
      <p>{!library.preferOwn ? `${length} of your ${own.length} fit the drills. They play practice songs, as you chose in the settings under Learn with.`
        : length >= OWN.enough ? `The drills now play your own songs. ${length} of ${own.length} fit.`
          : length === 0 ? 'None of your songs fits the drills so far.'
            : `${length} of your songs ${length === 1 ? 'fits' : 'fit'} the drills. With ${OWN.enough} the practice songs beside ${length === 1 ? 'it' : 'them'} go.`}</p>
      {out.length > 0 && <details className="unfit"><summary>{out.length === 1 ? 'One song stays out of the drills' : `${out.length} songs stay out of the drills`}</summary><ul className="quiet">{out.slice(0, 200).map((line, i) => <li key={i}>{line}</li>)}</ul></details>}
    </>
  );
}

/** Brings the player's own files in, from the desk or from the settings. */
export function ImportPanel(): ReactNode {
  const app = useApp();
  const library = useLibrary();
  const [result, setResult] = useState<{ added: number; problems: string[]; list: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [music, setMusic] = useState<string[]>([]);
  useEffect(() => { void app.bridge.call('musicFolder').then(setMusic); }, [app]);
  const known = new Set([...library.tracks.values()].map((t) => t.source.toLowerCase()));
  const waiting = music.filter((path) => !known.has(path.toLowerCase()));
  const bring = async (paths: string[], asList = false): Promise<void> => {
    if (paths.length === 0) return;
    setBusy(true);
    setResult(null);
    try { setResult(await app.importSongs(paths, asList)); } finally { setBusy(false); }
  };
  const dropped = async (paths: string[]): Promise<void> => {
    const files = await app.bridge.call('unfold', paths);
    // One folder on its own is a playlist.
    await bring(files, paths.length === 1 && files[0] !== paths[0]);
  };
  const drop = (e: DragEvent): void => { e.preventDefault(); void dropped([...e.dataTransfer.files].map((f) => app.bridge.pathOf(f)).filter(Boolean)); };
  return (
    <div className="sheet" role="dialog" aria-label="Add songs" onKeyDown={(e) => { if (e.code === 'Escape' && !busy) app.openImport(false); }}>
      <div className="sheet-card import" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
        <h2>Add your songs</h2>
        <p>Choose files or a whole folder, or drop them here. A folder also becomes a list with its name. MP3, WAV, FLAC, M4A, AAC and OGG work. Your files stay where they are.</p>
        <p>{`The drills play your songs. With ${OWN.enough} or more, the practice songs stay out. A drill needs a steady beat and about three minutes of music, or two when the song is fast.`}</p>
        <p className="quiet">Downloads from Spotify, Apple Music, JioSaavn and other streaming apps are locked, so no DJ program can load them. Use songs you own as files.</p>
        {busy && <div className="loading-line" role="status"><span>{library.busy ? `${library.busy.label}, ${library.busy.done} of ${library.busy.total}` : 'Working'}</span><Loading {...library.busy ?? { label: 'Working' }} /></div>}
        {result && <p role="status" className="result">{result.added === 0 ? 'No new songs were added.' : result.added === 1 ? 'One song added.' : `${result.added} songs added.`}{result.list && ` The list “${result.list}” holds this folder.`}</p>}
        {result && result.problems.length > 0 && <ul className="problems">{result.problems.slice(0, 40).map((p, i) => <li key={i}>{p}</li>)}</ul>}
        {result && <InDrills library={library} />}
        <div className="row">
          {waiting.length > 0 && <button type="button" className="main" disabled={busy} onClick={() => { void bring(waiting); }}>{waiting.length === 1 ? 'Add the new song in my Music folder' : `Add the ${waiting.length} new songs in my Music folder`}</button>}
          <button type="button" className={waiting.length > 0 ? 'soft' : 'main'} autoFocus disabled={busy} onClick={() => { void app.bridge.call('pickFiles').then((paths) => bring(paths)); }}>Choose files</button>
          <button type="button" className="soft" disabled={busy} onClick={() => { void app.bridge.call('pickFolder').then((paths) => bring(paths, true)); }}>Choose a folder</button>
          <button type="button" className="plain" disabled={busy} onClick={() => app.openImport(false)}>Close</button>
        </div>
      </div>
    </div>
  );
}
