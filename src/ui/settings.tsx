import { useEffect, useState, type ReactNode } from 'react';
import { KeyEditor } from '@/desk/editors';
import { gigPassed } from '@/lessons/curriculum';
import { SAMPLE_NAMES } from '@/pack/samples';
import { OWN } from '@/shared/tuning';
import type { CrossfaderCurve, OutputMode } from '@/shared/types';
import { useApp, useDesk, useLibrary, type SettingsPage } from './app';
import { Calibration } from './calibration';
import { CoachLine } from './coach-line';
import { useStems } from './hooks';
import { MidiPanel } from './midi-panel';
import { outputs, type Device } from './outputs';

const PAGES: [SettingsPage, string][] = [['sound', 'Sound'], ['music', 'Songs and stems'], ['sampler', 'Sampler'], ['keys', 'Keys'], ['midi', 'MIDI controller'], ['data', 'Progress and backup']];

/** One thing to choose: what it is and what it does on the left, the control on the right. */
export function Row({ name, about, children }: { name: string; about?: ReactNode; children: ReactNode }): ReactNode {
  return <div className="setting"><div><strong>{name}</strong>{about && <p className="quiet">{about}</p>}</div><div className="setting-control">{children}</div></div>;
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }): ReactNode {
  return <span className="choice" role="group" aria-label={label}>{options.map(([id, name]) => <button key={id} type="button" className={value === id ? 'on' : ''} aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}</span>;
}

/** A button that asks once before it does something that cannot be undone with a click. */
function Careful({ label, question, yes, onYes }: { label: string; question: string; yes: string; onYes: () => void }): ReactNode {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="soft" onClick={() => setAsking(true)}>{label}</button>;
  return <><span className="ask">{question}</span><button type="button" className="soft" autoFocus onClick={() => { setAsking(false); onYes(); }}>{yes}</button><button type="button" className="plain" onClick={() => setAsking(false)}>Leave it</button></>;
}

/** The devices Windows has right now. The list follows when the player plugs something in. */
function useDevices(): Device[] {
  const [devices, setDevices] = useState<Device[]>([]);
  useEffect(() => {
    let here = true;
    const look = (): void => { void outputs().then((found) => { if (here) setDevices(found); }); };
    look();
    navigator.mediaDevices.addEventListener('devicechange', look);
    return () => { here = false; navigator.mediaDevices.removeEventListener('devicechange', look); };
  }, []);
  return devices;
}

const MODES: { id: OutputMode; name: string; about: string }[] = [
  { id: 'split', name: 'Split', about: 'The room in your left ear, the next song in your right. Made for one pair of wired earphones.' },
  { id: 'speakers', name: 'Speakers', about: 'The room in full stereo. You cannot listen ahead to the next song.' },
  { id: 'two', name: 'Two outputs', about: 'The room on one sound device, the next song on your earphones at another.' },
];

function Sound(): ReactNode {
  const app = useApp();
  const { settings } = app;
  const devices = useDevices();
  const [tuning, setTuning] = useState(false);
  const measured = settings.latency[app.latencyKey];
  const used = devices.filter((d) => d.id === settings.mainDevice || (settings.output === 'two' && d.id === settings.previewDevice));
  const wireless = used.find((d) => d.bluetooth) ?? (settings.mainDevice === '' && measured !== undefined && measured > 150 ? { name: 'This sound device' } : undefined);
  const choose = (output: OutputMode): void => {
    // Two outputs need two devices. The first one that is not the room will do until the player picks another.
    const previewDevice = output === 'two' && !settings.previewDevice ? devices.find((d) => d.id !== settings.mainDevice)?.id ?? '' : settings.previewDevice;
    void app.saveSettings({ output, previewDevice });
  };
  const testRoom = async (): Promise<void> => { await app.ctx.resume(); app.graph.sample(5, 0.9); };
  const testEar = async (): Promise<void> => { await app.ctx.resume(); for (let i = 0; i < 4; i++) app.graph.click(app.engine.now() + 0.1 + i * 0.4, i === 0); };
  return (
    <>
      <div className="modes" role="radiogroup" aria-label="How you listen">
        {MODES.map((m) => {
          const missing = m.id === 'two' && devices.length < 2;
          return <button key={m.id} type="button" role="radio" aria-checked={settings.output === m.id} disabled={missing} className={settings.output === m.id ? 'on' : ''} onClick={() => choose(m.id)}><strong>{m.name}</strong><span>{missing ? 'Connect a second sound device first, such as a USB sound card.' : m.about}</span></button>;
        })}
      </div>
      <Row name="The room plays on" about="What your crowd would hear.">
        <select aria-label="The room plays on" value={settings.mainDevice} onChange={(e) => { void app.saveSettings({ mainDevice: e.target.value }); }}>
          <option value="">Whatever Windows uses</option>
          {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          {settings.mainDevice && !devices.some((d) => d.id === settings.mainDevice) && <option value={settings.mainDevice}>Not connected</option>}
        </select>
        <button type="button" className="soft" onClick={() => { void testRoom(); }}>Try it</button>
      </Row>
      {settings.output !== 'speakers' && (
        <Row name="Your earphones" about={settings.output === 'split' ? 'In Split, the next song is in your right ear.' : 'The songs you listen to with PFL.'}>
          {settings.output === 'two' && (
            <select aria-label="Your earphones" value={settings.previewDevice} onChange={(e) => { void app.saveSettings({ previewDevice: e.target.value }); }}>
              {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              {!devices.some((d) => d.id === settings.previewDevice) && <option value={settings.previewDevice}>Not connected</option>}
            </select>
          )}
          <button type="button" className="soft" onClick={() => { void testEar(); }}>Try it</button>
        </Row>
      )}
      {wireless && <p className="error">{wireless.name} seems to be wireless. Bluetooth sound arrives a fifth of a second late, which makes beatmatching a guess. Wired earphones make it easy.</p>}
      <Row name="Tapping" about={measured === undefined ? 'Not tuned for this device yet. It takes ten seconds and makes the tap drills fair.' : measured <= 0 ? 'Tuned for this device. You tap right with the sound.' : `Tuned for this device. Your tap comes ${measured} ms after the sound, and the drills allow for it.`}>
        <button type="button" className="soft" onClick={() => setTuning(true)}>{measured === undefined ? 'Tune it' : 'Tune it again'}</button>
      </Row>
      <Row name="Crossfader curve" about="Smooth for blending. Scratch opens fully right after the edge, for cutting.">
        <Choice<CrossfaderCurve> label="Crossfader curve" value={settings.curve} options={[['smooth', 'Smooth'], ['scratch', 'Scratch']]} onChange={(curve) => { void app.saveSettings({ curve }); }} />
      </Row>
      {(settings.openAll || gigPassed(app.progress, 3)) && (
        <Row name="Limiter" about="Catches the loudest peaks before they distort. You have learned to hear clipping, so now you may have the safety net. Good levels still sound better.">
          <label className="switch-box"><input type="checkbox" checked={settings.limiter} onChange={(e) => { void app.saveSettings({ limiter: e.target.checked }); }} /> {settings.limiter ? 'On' : 'Off'}</label>
        </Row>
      )}
      {tuning && <div className="sheet" role="dialog" aria-label="Tune the tapping"><div className="sheet-card"><Calibration onDone={() => setTuning(false)} /></div></div>}
    </>
  );
}

const gigabytes = (bytes: number): string => (bytes < 1e8 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

function Music(): ReactNode {
  const app = useApp();
  const library = useLibrary();
  const stems = useStems();
  const { engine, cacheBytes, ready } = app.loader.stems;
  const [, setSeen] = useState(0);
  const refresh = (): void => { void app.loader.refreshStems().then(() => setSeen((n) => n + 1)); };
  useEffect(refresh, [app]);
  const own = [...library.tracks.values()].filter((t) => !t.source.startsWith('practice:'));
  const checked = own.filter((t) => t.gridChecked).length;
  const made = Object.keys(ready).length;
  return (
    <>
      <Row name="Your songs" about={own.length === 0 ? 'Only the 12 practice songs so far. MP3, WAV, FLAC, M4A, AAC and OGG files work, and they stay where they are.' : `${own.length} of your own, ${checked} with a checked beatgrid, and 12 practice songs.`}>
        <button type="button" className="soft" onClick={() => app.openImport()}>Add songs</button>
      </Row>
      <Row name="Learn with" about={!app.settings.ownSongs ? 'The drills play the 12 practice songs. A song you load yourself before you press Start still plays.' : library.ownOnly ? `The drills play your own songs. ${library.usable.length} of ${own.length} fit. A few drills need a practice song and say why.` : `The drills play your songs, and practice songs beside them until ${OWN.enough} of yours fit: a steady tempo, four beats to the bar and about three minutes, or two when the song is fast. So far ${library.usable.length === 0 ? 'none do' : library.usable.length === 1 ? 'one does' : `${library.usable.length} do`}.`}>
        <Choice<'mine' | 'practice'> label="Learn with" value={app.settings.ownSongs ? 'mine' : 'practice'} options={[['mine', 'My songs'], ['practice', 'Practice songs']]} onChange={(v) => { void app.saveSettings(v === 'mine' ? { ownSongs: true } : { ownSongs: false, deckSongs: [null, null], songsFrom: null }); }} />
      </Row>
      <Row
        name="Stems" about={engine.kind === 'rough'
          ? <>Rough split. {engine.reason} Voice, drums, bass and instruments still come apart on this computer, only less cleanly. The README tells how to install the separator.</>
          : engine.kind === 'gpu' ? 'Your graphics card takes songs apart into voice, drums, bass and instruments. A song takes well under a minute.' : 'The processor takes songs apart into voice, drums, bass and instruments. That needs a few minutes for each song.'}
      >
        {stems.jobs.length > 0 ? <><span>{stems.jobs.length} to go</span><button type="button" className="soft" onClick={() => stems.cancelAll()}>Cancel</button></> : <span className="quiet">{made === 0 ? 'None made yet' : made === 1 ? '1 song ready' : `${made} songs ready`}</span>}
      </Row>
      <Row name="Space for stems" about={`Using ${gigabytes(cacheBytes)}. When it is full, the stems you have not used for the longest time go first. They can always be made again.`}>
        <select aria-label="Space for stems" value={app.settings.stemCacheGb} onChange={(e) => { void app.saveSettings({ stemCacheGb: Number(e.target.value) }).then(refresh); }}>
          {[5, 10, 20, 50, 100].map((n) => <option key={n} value={n}>Up to {n} GB</option>)}
        </select>
        {made > 0 && <Careful label="Clear" question="Delete all stems?" yes="Delete them" onYes={() => { void app.bridge.call('clearStems').then(refresh); }} />}
      </Row>
    </>
  );
}

function Sampler(): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const change = (slot: number, path: string | null): void => { void app.saveSettings({ samples: Array.from({ length: 8 }, (_, i) => (i === slot ? path : app.settings.samples[i] ?? null)) }); };
  return (
    <>
      <p className="quiet">The eight pads of the Sampler page. Put any short sound of your own on a pad: a shout, your name, a tabla roll.</p>
      <ol className="slots">
        {SAMPLE_NAMES.map((name, i) => {
          const own = desk.sampleNames[i];
          return (
            <li key={name}>
              <b>{i + 1}</b>
              <span><strong>{own ?? name}</strong>{own && <small>in place of {name}</small>}</span>
              <button type="button" className="soft" aria-label={`Play ${own ?? name}`} onClick={() => { void app.ctx.resume(); app.graph.sample(i, 0.9); }}>Play</button>
              <button type="button" className="soft" aria-label={`Change pad ${i + 1}`} onClick={() => { void app.bridge.call('pickSample').then((path) => { if (path) change(i, path); }); }}>Change</button>
              {own && <button type="button" className="plain" aria-label={`Put ${name} back`} onClick={() => change(i, null)}>Put back</button>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function Data(): ReactNode {
  const app = useApp();
  const [told, setTold] = useState<string | null>(null);
  const run = async (what: () => Promise<string | null>): Promise<void> => { try { setTold(await what()); } catch (error) { setTold(`That did not work: ${error instanceof Error ? error.message : String(error)}`); } };
  return (
    <>
      {told && <p role="status" className="told">{told}</p>}
      <Row name="Open every level" about="Every drill, gig and control at once, in any order. Your stars stay as they are, and switching it off brings the path back.">
        <label className="switch-box"><input type="checkbox" checked={app.settings.openAll} onChange={(e) => { void app.saveSettings({ openAll: e.target.checked }); }} /> {app.settings.openAll ? 'On' : 'Off'}</label>
      </Row>
      <Row name="Backup" about="One file with your progress, settings, lists, cues and beatgrids. Songs and recordings are files of their own and are not in it. The app also keeps a copy by itself.">
        <button type="button" className="soft" onClick={() => { void run(async () => { const path = await app.bridge.call('saveBackup'); return path ? `Saved to ${path}` : null; }); }}>Save a backup</button>
        <Careful label="Restore" question="This replaces everything with what is in the backup." yes="Choose the file" onYes={() => { void run(async () => { const done = await app.bridge.call('restoreBackup'); if (done) window.location.reload(); return done === false ? 'That file is not a VIBE DJ backup, so nothing was changed.' : null; }); }} />
      </Row>
      <Row name="Start again" about="Stars, gigs and skill bars go back to the first evening. Songs, lists, cues, recordings and settings stay. A full copy goes into the backup folder first.">
        <Careful label="Reset progress" question="Back to the first evening?" yes="Reset it" onYes={() => { void run(async () => { await app.resetProgress(); return 'Done. The map is dark again, except for the bedroom.'; }); }} />
      </Row>
      <Row name="Where everything is" about="Database, recordings, stems and backups, all on this computer. Only Pairs goes online, when you ask it to, with a playlist link or the names of songs.">
        <button type="button" className="soft" onClick={() => { void app.bridge.call('showDataFolder'); }}>Open the folder</button>
      </Row>
      <p className="quiet">VIBE DJ {app.boot.version}</p>
    </>
  );
}

export function Settings({ at = 'sound' }: { at?: SettingsPage }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const [page, setPage] = useState<SettingsPage>(at);
  const go = (next: SettingsPage): void => { desk.learn(null); setPage(next); };
  return (
    <main className="page tabbed">
      <header className="page-head"><button type="button" className="plain" onClick={() => { desk.learn(null); app.home(); }}>To the map</button><h1>Settings</h1><CoachLine /></header>
      <div className="tabbed-body">
        <nav className="side" aria-label="Settings">{PAGES.map(([id, name]) => <button key={id} type="button" className={page === id ? 'on' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => go(id)}>{name}</button>)}</nav>
        <section className="tab" key={page} aria-label={PAGES.find(([id]) => id === page)![1]}>
          {page === 'sound' ? <Sound /> : page === 'music' ? <Music /> : page === 'sampler' ? <Sampler /> : page === 'keys' ? <KeyEditor /> : page === 'midi' ? <MidiPanel /> : <Data />}
        </section>
      </div>
    </main>
  );
}
