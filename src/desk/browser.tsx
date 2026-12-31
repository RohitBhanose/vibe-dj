import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatTime } from '@/shared/music';
import type { BeatsPerBar, Track } from '@/shared/types';
import { useApp, useDesk, useLibrary } from '@/ui/app';
import { useStems } from '@/ui/hooks';
import type { SortKey } from './library';
import { PlanPanel } from './editors';
import { parseRule } from './rules';
import { Loading, On, Press } from './widgets';

const ROW = 30;

interface Column { key: SortKey; name: string; className: string; show: (t: Track) => ReactNode }
const COLUMNS: Column[] = [
  { key: 'title', name: 'Title', className: 'c-title', show: (t) => t.title },
  { key: 'artist', name: 'Artist', className: 'c-artist', show: (t) => t.artist },
  { key: 'genre', name: 'Genre', className: 'c-genre', show: (t) => t.genre },
  { key: 'bpm', name: 'BPM', className: 'c-number', show: (t) => t.analysis?.grid.bpm.toFixed(1) ?? '' },
  { key: 'key', name: 'Key', className: 'c-key', show: (t) => t.analysis?.key ?? '' },
  { key: 'energy', name: 'Energy', className: 'c-energy', show: (t) => (t.energy ? <span className="energy" aria-label={`Energy ${t.energy}`}>{Array.from({ length: 5 }, (_, i) => <i key={i} className={i < t.energy! ? 'on' : ''} />)}</span> : '') },
  { key: 'duration', name: 'Time', className: 'c-number c-time', show: (t) => formatTime(t.duration) },
];

/** A box that asks for one line of text, in place of a system dialog. */
function LineInput({ label, start = '', hint, check, onDone, onCancel }: { label: string; start?: string; hint?: string; check?: (text: string) => string | null; onDone: (text: string) => void; onCancel: () => void }): ReactNode {
  const [text, setText] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const submit = (): void => {
    const problem = text.trim() === '' ? 'Write something first.' : check?.(text) ?? null;
    if (problem) setError(problem); else onDone(text.trim());
  };
  return (
    <form className="line-input" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label>{label}<input autoFocus value={text} onChange={(e) => { setText(e.target.value); setError(null); }} onKeyDown={(e) => { if (e.code === 'Escape') onCancel(); }} /></label>
      {(error ?? hint) && <p className={error ? 'error' : ''}>{error ?? hint}</p>}
      <div className="row"><button type="submit" className="soft">Save</button><button type="button" className="plain" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function Lists(): ReactNode {
  const desk = useDesk();
  const library = useLibrary();
  const [editing, setEditing] = useState<{ kind: 'list' | 'filter' | 'rename' | 'rule'; id?: string } | null>(null);
  const { list } = desk.browser;
  const mine = [...library.tracks.values()].some((t) => !t.source.startsWith('practice:'));
  const pick = (id: string | null): void => desk.browse({ list: id });
  const entry = (id: string | null, name: string, extra = ''): ReactNode => (
    <button key={id ?? 'all'} type="button" className={list === id ? 'on' : ''} data-list={id ?? 'all'} onClick={() => pick(id)}
      onDragOver={(e) => { if (extra === 'list' && e.dataTransfer.types.includes('text/track')) e.preventDefault(); }}
      onDrop={(e) => { const track = e.dataTransfer.getData('text/track'); if (track && id) library.addToList(id, [track]); }}>{name}</button>
  );
  const current = library.lists.find((l) => l.id === list);
  if (!mine && library.lists.length === 0 && !desk.can('lists')) return null;
  if (editing) {
    const { kind, id } = editing;
    const close = (): void => setEditing(null);
    const old = library.lists.find((l) => l.id === id);
    const isRule = kind === 'filter' || kind === 'rule';
    return (
      <nav className="lists">
        <LineInput
          label={isRule ? 'Show songs where' : 'Name of the list'} start={kind === 'rename' ? old?.name ?? '' : kind === 'rule' ? old?.rule ?? '' : ''}
          {...(isRule ? { hint: 'For example: bpm 118-122 and genre bollywood', check: (text: string) => { const rule = parseRule(text); return 'error' in rule ? rule.error : null; } } : {})}
          onCancel={close}
          onDone={(text) => {
            if (kind === 'list') pick(library.addList(text, 'list').id);
            else if (kind === 'filter') pick(library.addList(text, 'filter', text).id);
            else void library.saveLists(library.lists.map((l) => (l.id === id ? { ...l, ...(kind === 'rename' ? { name: text } : { rule: text }) } : l)));
            close();
          }}
        />
      </nav>
    );
  }
  return (
    <nav className="lists" aria-label="Lists">
      {entry(null, 'All songs')}
      {mine && entry('mine', 'My songs')}
      {mine && entry('practice', 'Practice set')}
      {library.lists.map((l) => entry(l.id, l.kind === 'filter' ? `${l.name}` : l.name, l.kind))}
      <On gear="lists">
        <div className="list-tools">
          <button type="button" className="plain" data-control="list-add" onClick={() => setEditing({ kind: 'list' })}>New list</button>
          <button type="button" className="plain" data-control="filter-add" onClick={() => setEditing({ kind: 'filter' })}>New filter folder</button>
          {current && (
            <>
              <button type="button" className="plain" onClick={() => setEditing({ kind: 'rename', id: current.id })}>Rename</button>
              {current.kind === 'filter' && <button type="button" className="plain" onClick={() => setEditing({ kind: 'rule', id: current.id })}>Change rule</button>}
              <button type="button" className="plain" onClick={() => { pick(null); void library.saveLists(library.lists.filter((l) => l !== current)); }}>Delete {current.kind === 'filter' ? 'folder' : 'list'}</button>
            </>
          )}
        </div>
      </On>
    </nav>
  );
}

function Details({ track }: { track: Track }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const library = useLibrary();
  const stems = useStems();
  const [tag, setTag] = useState('');
  const [confirm, setConfirm] = useState(false);
  const practice = track.source.startsWith('practice:');
  const job = stems.jobs.find((j) => j.id === track.id);
  const ready = practice ? 'true' : app.loader.stems.ready[track.id];
  const deck = ([0, 1] as const).find((d) => desk.engine.decks[d].track?.id === track.id);
  return (
    <aside className="details" aria-label="Track details">
      <div className="details-head">
        {track.hasCover && <img src={`/cover/${encodeURIComponent(track.id)}`} alt="" />}
        <div><strong>{track.title}</strong><span>{track.artist || 'Unknown artist'}</span></div>
      </div>
      {track.missing && (
        <p className="error">The file is not where it was. <button type="button" className="plain" onClick={() => { void app.bridge.call('relocate', track.id).then((moved) => { if (moved) library.update(track.id, { source: moved.source, missing: false }); }); }}>Find file</button></p>
      )}
      <div className="field" data-control="energy"><span>Energy</span>
        <span className="energy pick">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-label={`Energy ${n}`} aria-pressed={track.energy === n} className={n <= (track.energy ?? 0) ? 'on' : ''} onClick={() => library.update(track.id, { energy: track.energy === n ? null : n })} />)}</span>
      </div>
      <div className="field"><span>Beats in a bar</span>
        <select aria-label="Beats in a bar" value={track.analysis?.grid.beatsPerBar ?? 4} disabled={!track.analysis} onChange={(e) => {
          const beatsPerBar = Number(e.target.value) as BeatsPerBar;
          const analysis = { ...track.analysis!, grid: { ...track.analysis!.grid, beatsPerBar } };
          if (deck !== undefined) desk.setGrid(deck, analysis.grid); else library.update(track.id, { analysis });
        }}>{[3, 4, 6, 7].map((n) => <option key={n} value={n}>{n}{n === 6 ? ' (dadra)' : n === 7 ? ' (rupak)' : ''}</option>)}</select>
      </div>
      <label className="field"><span>Grid checked</span><input type="checkbox" checked={track.gridChecked} onChange={(e) => library.update(track.id, { gridChecked: e.target.checked })} /></label>
      <div className="tags">
        {track.tags.map((t) => <button key={t} type="button" className="tag" title="Remove this tag" onClick={() => library.update(track.id, { tags: track.tags.filter((x) => x !== t) })}>{t} ×</button>)}
        <form onSubmit={(e) => { e.preventDefault(); const t = tag.trim().toLowerCase(); if (t && !track.tags.includes(t)) library.update(track.id, { tags: [...track.tags, t] }); setTag(''); }}>
          <input aria-label="Add a tag" placeholder="Add a tag" value={tag} onChange={(e) => setTag(e.target.value)} />
        </form>
      </div>
      <div className="details-actions">
        {deck !== undefined
          ? <button type="button" className="soft" data-control="grid-open" onClick={() => desk.openGrid(deck)}>Edit beatgrid</button>
          : <p className="quiet">Load it to edit its beatgrid.</p>}
        {desk.can('stems') && (ready && !job && !(ready === 'rough' && stems.lacks(track.id))
          ? <p className="quiet">{ready === 'true' ? 'Stems are built in.' : ready === 'rough' ? 'Stems ready, rough split.' : 'Stems ready.'}</p>
          : job ? <p className="quiet">{job.state === 'failed' ? job.note : `${job.state === 'working' ? `Making stems, ${Math.round(job.progress * 100)}%` : 'Waiting for stems'}. `}<button type="button" className="plain" onClick={() => stems.cancel(track.id)}>{job.state === 'failed' ? 'Dismiss' : 'Cancel'}</button></p>
            : <button type="button" className="soft" onClick={() => stems.add([track.id])}>{ready === 'rough' ? 'Make better stems' : 'Make stems'}</button>)}
        {library.lists.some((l) => l.kind === 'list') && (
          <select aria-label="Add to list" data-control="add-to-list" value="" onChange={(e) => library.addToList(e.target.value, [track.id])}>
            <option value="" disabled>Add to list</option>
            {library.lists.filter((l) => l.kind === 'list').map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        {!practice && (confirm
          ? <span className="row"><button type="button" className="soft" onClick={() => { setConfirm(false); desk.browse({ selected: null }); void library.remove([track.id]); }}>Remove from VIBE DJ</button><button type="button" className="plain" onClick={() => setConfirm(false)}>Keep</button></span>
          : <button type="button" className="plain" onClick={() => setConfirm(true)}>Remove</button>)}
      </div>
    </aside>
  );
}

export function TrackBrowser({ compact = false }: { compact?: boolean }): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const library = useLibrary();
  const stems = useStems();
  const { list, search, sort, down, selected } = desk.browser;
  const box = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 300 });
  const rows = useMemo(() => library.view(list, search, sort, down),
    // The library changes in place, so its version stands for its content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [library, library.version, list, search, sort, down]);
  const isList = library.lists.find((l) => l.id === list && l.kind === 'list');
  const columns = [...(isList && !compact ? [{ key: 'order', name: 'No.', className: 'c-order', show: (t: Track) => isList.trackIds.indexOf(t.id) + 1 } satisfies Column] : []), ...COLUMNS.filter((c) => (c.key !== 'bpm' || desk.can('bpm')) && (c.key !== 'key' || desk.can('key')) && (c.key !== 'energy' || desk.can('tags')) && !(compact && c.key === 'genre'))];
  const track = selected ? library.get(selected) : undefined;

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => setScroll((s) => ({ ...s, height: el.clientHeight })));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep the selected row in view when it moves by keyboard.
  useEffect(() => {
    const el = box.current;
    const at = rows.findIndex((t) => t.id === selected);
    if (!el || at < 0) return;
    if (at * ROW < el.scrollTop) el.scrollTop = at * ROW;
    else if ((at + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (at + 1) * ROW - el.clientHeight;
  }, [selected, rows]);

  const first = Math.max(0, Math.floor(scroll.top / ROW) - 4);
  const visible = rows.slice(first, first + Math.ceil(scroll.height / ROW) + 8);
  const waiting = stems.jobs.filter((j) => j.state !== 'failed');
  return (
    <section className={`browser ${compact ? 'compact' : ''}`} aria-label="Songs">
      {!compact && <Lists />}
      <div className={`songs ${isList && !compact ? 'in-list' : ''}`}>
        <div className="song-tools">
          <input
            id="search" data-control="search" type="search" placeholder="Search songs" aria-label="Search songs" value={search} onChange={(e) => desk.browse({ search: e.target.value })}
            onKeyDown={(e) => {
              if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { if (e.altKey) return; e.preventDefault(); desk.scrollBrowser(e.code === 'ArrowDown' ? 1 : -1); } else if (e.code === 'Escape') { desk.browse({ search: '' }); e.currentTarget.blur(); }
            }}
          />
          <span className="count">{rows.length === 1 ? '1 song' : `${rows.length} songs`}</span>
          {library.busy && <span className="count busy" role="status">{library.busy.label}, {library.busy.done} of {library.busy.total} <Loading {...library.busy} /></span>}
          {waiting.length > 0 && <span className="count busy" role="status">{stems.paused ? 'Stems wait until the gig is over' : `Making stems: ${waiting.length} to go, ${Math.round((waiting.find((j) => j.state === 'working')?.progress ?? 0) * 100)}%`} <button type="button" className="plain" onClick={() => stems.cancelAll()}>Cancel</button></span>}
          {desk.can('stems') && !compact && waiting.length === 0 && rows.some((t) => !t.source.startsWith('practice:') && stems.lacks(t.id)) && <button type="button" className="plain" onClick={() => stems.add(rows.map((t) => t.id))}>Make stems for this list</button>}
          {!compact && <span className="tools-end"><Press id="plan-open">Plan</Press><button type="button" className="soft" data-control="songs-add" onClick={() => app.openImport()}>Add songs</button></span>}
        </div>
        <div className="song-head" role="row">
          {columns.map((c) => (
            <button key={c.key} type="button" data-control={`sort-${c.key}`} className={`${c.className} ${sort === c.key ? 'on' : ''}`} onClick={() => desk.browse(sort === c.key ? { down: !down } : { sort: c.key, down: false })}>{c.name}{sort === c.key && <i className={down ? 'down' : 'up'} aria-hidden />}</button>
          ))}
          <span className="c-load" />
        </div>
        <div
          className="song-rows" ref={box} data-control="tracks" tabIndex={0} role="listbox" aria-label="Song list" onScroll={(e) => { const { scrollTop } = e.currentTarget; setScroll((s) => ({ ...s, top: scrollTop })); }}
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey) return;
            const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8, Home: -1e6, End: 1e6 }[e.code];
            if (by !== undefined) { e.preventDefault(); desk.scrollBrowser(by); }
            if (isList && selected && e.code === 'Delete') library.removeFromList(isList.id, selected);
          }}
        >
          <div style={{ height: rows.length * ROW }}>
            {visible.map((t, i) => (
              <div
                key={t.id} role="option" aria-selected={t.id === selected} data-track={t.id} className={`song ${t.id === selected ? 'on' : ''} ${t.missing ? 'missing' : ''}`} style={{ transform: `translateY(${(first + i) * ROW}px)` }}
                draggable onDragStart={(e) => e.dataTransfer.setData('text/track', t.id)}
                onClick={() => desk.browse({ selected: t.id })} onDoubleClick={() => { void desk.load(desk.engine.decks[0].playing ? 1 : 0, t.id); }}
              >
                {columns.map((c) => (
                  <span key={c.key} className={c.className}>
                    {c.show(t)}
                    {c.key === 'title' && desk.can('bpm') && desk.unsure(t) && <em title="The beat was hard to hear. Load the song and press Beat off? to put it right.">Beat unsure</em>}
                    {c.key === 'title' && desk.can('details') && !t.gridChecked && t.analysis && <em title="Nobody has checked this beatgrid yet.">Grid unchecked</em>}
                    {c.key === 'title' && !t.analysis && !t.source.startsWith('practice:') && <em>Waiting to be measured</em>}
                    {c.key === 'title' && t.missing && <em>File missing</em>}
                  </span>
                ))}
                <span className="c-load">
                  {([0, 1] as const).map((d) => <button key={d} type="button" tabIndex={t.id === selected ? 0 : -1} className={`deck-${d + 1}`} aria-label={`Load ${t.title} on deck ${d + 1}`} title={`Load on deck ${d + 1}`} onClick={(e) => { e.stopPropagation(); desk.browse({ selected: t.id }); void desk.load(d, t.id); }}>{d + 1}</button>)}
                  {isList && t.id === selected && !compact && sort === 'order' && !down && search === '' && (
                    <>
                      <button type="button" aria-label="Move up" title="Move up" onClick={(e) => { e.stopPropagation(); library.moveInList(isList.id, t.id, -1); }}>↑</button>
                      <button type="button" aria-label="Move down" title="Move down" onClick={(e) => { e.stopPropagation(); library.moveInList(isList.id, t.id, 1); }}>↓</button>
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
          {rows.length === 0 && <p className="empty">{search ? `Nothing matches "${search}".` : list && isList ? 'This list is empty. Drag songs onto its name, or use Add to list in the details.' : 'No songs here yet.'}</p>}
        </div>
      </div>
      {!compact && desk.planOpen && desk.can('plan') && <PlanPanel />}
      {!compact && !(desk.planOpen && desk.can('plan')) && <On gear="details">{track ? <Details key={track.id} track={track} /> : <aside className="details none"><p className="quiet">Click a song to see its details.</p></aside>}</On>}
    </section>
  );
}
