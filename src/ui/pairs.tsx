import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { bestPairs, lacking, type Pair, type PairKind, type Song } from '@/pairs/match';
import type { From, Pairs } from '@/pairs/session';
import { FAMILY_NAMES } from '@/pairs/vibe';
import { Loading } from '@/desk/widgets';
import { PAIR } from '@/shared/tuning';
import { useApp, useLibrary } from './app';

export function usePairs(): Pairs {
  const { pairs } = useApp();
  useSyncExternalStore(pairs.subscribe, () => pairs.version);
  return pairs;
}

/** The free key that Google wants before it shows a playlist of YouTube. */
function KeyRow(): ReactNode {
  const app = useApp();
  const [key, setKey] = useState('');
  const keep = (): void => { if (key.trim()) void app.saveSettings({ youtubeKey: key.trim() }).then(() => app.pairs.changed()); };
  return (
    <div className="pairs-key">
      <p><strong>YouTube wants a free key, once.</strong> Open the Google page, sign in, press Enable for YouTube Data API v3, then choose Credentials, Create credentials, API key. Copy the key into this box. It stays on this computer and is only sent to Google.</p>
      <div className="row"><button type="button" className="soft" onClick={() => { void app.bridge.call('openKeyPage'); }}>Open the Google page</button><input aria-label="YouTube key" placeholder="Your key" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.code === 'Enter') { e.preventDefault(); keep(); } }} /><button type="button" className="soft" disabled={!key.trim()} onClick={keep}>Keep the key</button></div>
      <p className="quiet">Without a key, paste the songs themselves, one to a line.</p>
    </div>
  );
}

function PairRow({ pair }: { pair: Pair }): ReactNode {
  const app = useApp();
  const { a, b, kind } = pair;
  const missing = [a, b].filter((s) => s.file === null);
  const one = (s: Song, role: string): ReactNode => <div className="pair-song">{kind === 'mashup' && <small>{role}</small>}<strong>{s.title}</strong><span>{s.artist}</span></div>;
  return (
    <li className="pair" data-pair={pair.id}>
      <div className="pair-songs">{one(a, 'Music of')}{one(b, 'Voice of')}</div>
      <div className="pair-why"><strong className={pair.score >= PAIR.great ? 'great' : ''}>{pair.score >= PAIR.great ? 'Great fit' : 'Good fit'}</strong><span>{pair.why.join('. ').replace(/(^|\. )\p{Ll}/gu, (c) => c.toUpperCase())}.</span></div>
      {missing.length === 0
        ? <button type="button" className="soft" title="Both songs on the full desk, with Sync on" onClick={() => { void app.tryPair(pair); }}>Try it</button>
        : <span className="quiet pair-missing" title="To play a pair, both songs have to be in VIBE DJ as files">{missing.length === 2 ? 'You have neither as a file' : `No file of ${missing[0]!.title}`}</span>}
    </li>
  );
}

function SongRow({ song, partners, on }: { song: Song; partners: number; on: boolean }): ReactNode {
  const pairs = usePairs();
  const gap = lacking(song);
  return (
    <li>
      <button type="button" aria-pressed={on} className={on ? 'on' : ''} onClick={() => pairs.set({ picked: on ? null : song.id })}>
        <span className="pair-song"><strong>{song.title}</strong><span>{song.artist || 'Artist not given'}</span></span>
        <span className="pair-facts">{gap && !pairs.busy ? <em>{gap}</em> : <>{song.bpm !== null && <span>{song.told ? 'about ' : ''}{Math.round(song.bpm)} BPM</span>}{song.key && <span>{song.key}</span>}{song.kind && <span>{FAMILY_NAMES[song.kind]}</span>}</>}</span>
        <span className="pair-count">{partners === 0 ? '' : partners}</span>
      </button>
    </li>
  );
}

const KINDS: [PairKind, string][] = [['mix', 'To mix'], ['mashup', 'For a mashup']];

function Result(): ReactNode {
  const pairs = usePairs();
  const { songs, kind, picked, busy } = pairs;
  const count = new Map<string, number>();
  for (const p of pairs.pairs) if (p.kind === kind) for (const s of [p.a, p.b]) count.set(s.id, (count.get(s.id) ?? 0) + 1);
  const shown = bestPairs(pairs.pairs, kind, picked);
  const song = songs.find((s) => s.id === picked);
  const known = songs.filter((s) => lacking(s) === null).length;
  return (
    <div className="pairs-result">
      <section aria-label="Songs of the playlist">
        <h2>{pairs.name}</h2>
        <p className="quiet">{`${songs.length} songs, ${songs.filter((s) => s.file).length} of them yours as files.${!busy && known < songs.length ? ` ${songs.length - known} could not be compared.` : ''}`} Click a song to see what goes with it.</p>
        <ul className="pairs-songs">{songs.map((s) => <SongRow key={s.id} song={s} partners={count.get(s.id) ?? 0} on={s.id === picked} />)}</ul>
      </section>
      <section aria-label="Pairs">
        <div className="pairs-tools">
          <h2>{song ? `Goes with ${song.title}` : 'Go well together'}</h2>
          <span className="choice" role="group" aria-label="What for">{KINDS.map(([id, name]) => <button key={id} type="button" className={kind === id ? 'on' : ''} aria-pressed={kind === id} onClick={() => pairs.set({ kind: id })}>{name}</button>)}</span>
          {song && <button type="button" className="plain" onClick={() => pairs.set({ picked: null })}>Show all</button>}
        </div>
        {shown.length > 0 ? <ul className="pairs-list">{shown.map((p) => <PairRow key={p.id} pair={p} />)}</ul>
          : <p className="empty">{busy ? 'Pairs appear here as songs become known.' : song && lacking(song) ? `${song.title} cannot be compared: ${lacking(song)!.toLowerCase()}.` : kind === 'mashup' ? 'No two songs here share a tempo, a fitting key and a similar feel. Look under To mix.' : 'No two songs here are close enough in tempo and feel.'}</p>}
      </section>
    </div>
  );
}

/** Which songs of a playlist go together. The player asks for it, and what to play stays their choice. */
export function PairsPage(): ReactNode {
  const app = useApp();
  const library = useLibrary();
  const pairs = usePairs();
  const [list, setList] = useState('');
  const own = [...library.tracks.values()].some((t) => !t.source.startsWith('practice:'));
  const find = (from: From): void => { void pairs.find(from); };
  const { busy } = pairs;
  return (
    <main className="page pairs-page">
      <header className="page-head"><button type="button" className="plain" onClick={() => app.home()}>To the map</button><h1>Songs that go together</h1></header>
      <form className="pairs-from" onSubmit={(e) => { e.preventDefault(); find({ kind: 'pasted', text: pairs.text }); }}>
        <label htmlFor="pairs-text">Paste a playlist link from Spotify, Apple Music, YouTube or YouTube Music, or the songs themselves, one to a line.</label>
        <textarea id="pairs-text" rows={3} spellCheck={false} placeholder={'https://open.spotify.com/playlist/...\nor\nKesariya - Arijit Singh'} value={pairs.text} onChange={(e) => pairs.set({ text: e.target.value })} />
        <p className="pairs-warning" role="note"><strong>These are suggestions, not rules.</strong> Rare and less popular songs, and remixes, live or other versions of a song, may be matched wrongly or left out, because little is known about them. Listen before you play them to anyone.</p>
        {(pairs.wantsKey) && <KeyRow />}
        <div className="row">
          <button type="submit" className="main" disabled={busy !== null || pairs.wantsKey}>Find pairs</button>
          <label className="soft file-button">Open a list file<input type="file" accept=".csv,.txt,.tsv" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void file.text().then((text) => { pairs.set({ text }); find({ kind: 'pasted', text }); }); }} /></label>
          {own && (
            <select aria-label="Songs already in VIBE DJ" value={list} disabled={busy !== null} onChange={(e) => { setList(''); find({ kind: 'mine', list: e.target.value === 'mine' ? null : e.target.value }); }}>
              <option value="" disabled>Use songs I have here</option>
              <option value="mine">All my songs</option>
              {library.lists.filter((l) => l.kind === 'list').map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )}
          {busy && <button type="button" className="plain" onClick={() => pairs.stop()}>Stop</button>}
          {pairs.isYoutube && !pairs.wantsKey && <button type="button" className="plain" onClick={() => { void app.saveSettings({ youtubeKey: '' }).then(() => pairs.changed()); }}>Change the YouTube key</button>}
          <span className="quiet pairs-private">Your data stays here. Only the link or the names of the songs go out, to look them up at Spotify, Apple, MusicBrainz, ReccoBeats and YouTube.</span>
        </div>
      </form>
      {pairs.problem && <p className="error" role="alert">{pairs.problem}</p>}
      {pairs.notes.map((n) => <p key={n} className="pairs-note" role="status">{n}</p>)}
      {busy && (
        <div className="loading-line" role="status">
          <span>{busy.total === 0 ? 'Reading the playlist' : `Looking up songs, ${busy.done} of ${busy.total}`}</span>
          <Loading label={busy.total === 0 ? 'Reading the playlist' : 'Looking up songs'} {...busy} />
          {pairs.rare > 10 && <span className="quiet">The rare ones take a few minutes. You can use the pairs meanwhile.</span>}
        </div>
      )}
      {pairs.songs.length > 0 && <Result />}
    </main>
  );
}
