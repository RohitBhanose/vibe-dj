import { comboOf, keyMap } from '@/script/keys';
import { repeats } from '@/script/scripts';
import type { App } from './app';
import { toggleFullScreen } from './full-screen';

const typing = (target: EventTarget | null): boolean => target instanceof HTMLInputElement ? !['checkbox', 'radio', 'range', 'button'].includes(target.type) : target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

/** Tab goes from the search box to the lists to the songs, then on to the rest of the page. */
function moveThroughBrowser(e: KeyboardEvent): boolean {
  const zones = ['#search', '.lists button.on', '.song-rows'].flatMap((s) => document.querySelector<HTMLElement>(s) ?? []);
  if (zones.length === 0) return false;
  const now = document.activeElement;
  const at = zones.findIndex((z) => z === now || (z.matches('.on') && now?.closest('.lists')));
  const next = now === document.body || now === null ? zones[e.shiftKey ? zones.length - 1 : 0] : at < 0 ? undefined : zones[at + (e.shiftKey ? -1 : 1)];
  if (!next) return false;
  next.focus();
  return true;
}

/** Connects the real keyboard to the desk. Returns what disconnects it again. */
export function listen(app: App): () => void {
  const { desk } = app;
  const down = (e: KeyboardEvent): void => {
    if (desk.learning !== null && desk.takeKey(e)) { e.preventDefault(); e.stopPropagation(); return; }
    // Alt alone would move the focus to a menu, and Alt with an arrow would leave the page.
    if (e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'F10') { e.preventDefault(); return; }
    if (e.code === 'F11') { e.preventDefault(); if (!e.repeat) toggleFullScreen(); return; }
    if (!app.deskOpen) { if (e.altKey) e.preventDefault(); return; }
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
    const inText = typing(e.target);
    if (app.onTap && plain && e.code === 'Space' && !inText) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) app.onTap(e.timeStamp); return; }
    if (e.code === 'Tab' && plain && moveThroughBrowser(e)) { e.preventDefault(); return; }
    const script = keyMap(desk.settings.keys).get(comboOf(e));
    // The one plain letter with a job is N, and only once the player scratches. In the search box it is just a letter.
    const letter = plain && !e.shiftKey && /^Key[A-Z]$/.test(e.code);
    if (script && !(inText && plain) && !(letter && e.code === 'KeyN' && script === 'crossfader_cut' && !desk.can('vinyl'))) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) { if (repeats(script)) desk.scripts.run(script, { polite: true }); return; }
      desk.hold(`key ${e.code}`, script, desk.activeDeck, true);
      return;
    }
    if (e.altKey) { e.preventDefault(); return; }
    if (plain && !inText && e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key)) document.querySelector<HTMLInputElement>('#search')?.focus();
  };
  const up = (e: KeyboardEvent): void => {
    if (e.altKey || e.code.startsWith('Alt')) e.preventDefault();
    desk.letGo(`key ${e.code}`);
  };
  const blur = (): void => desk.releaseAll();
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down, true);
    window.removeEventListener('keyup', up, true);
    window.removeEventListener('blur', blur);
  };
}
