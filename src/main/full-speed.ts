import { constants, getPriority, setPriority } from 'node:os';
import { app } from 'electron';
import koffi from 'koffi';

const SET_INFORMATION = 0x0200;
const POWER_THROTTLING = 4;
const EXECUTION_SPEED = 1;
const ABOVE_NORMAL = constants.priority.PRIORITY_ABOVE_NORMAL;

/** Has to be set before the first window opens. The thread that makes the sound then never waits for helpers that other programs hold up. */
export const SOUND_FIRST = ['js-flags', '--single-threaded-gc'] as const;

/** Tells Windows not to slow this process down, or does nothing where that cannot be said. */
function unthrottler(): (pid: number) => void {
  if (process.platform !== 'win32') return () => undefined;
  try {
    const kernel = koffi.load('kernel32.dll');
    const State = koffi.struct({ version: 'uint32', control: 'uint32', state: 'uint32' });
    const open = kernel.func('OpenProcess', 'void *', ['uint32', 'bool', 'uint32']);
    const set = kernel.func('SetProcessInformation', 'bool', ['void *', 'int', koffi.pointer(State), 'uint32']);
    const close = kernel.func('CloseHandle', 'bool', ['void *']);
    return (pid) => {
      const handle: unknown = open(SET_INFORMATION, false, pid);
      if (!handle) return;
      set(handle, POWER_THROTTLING, { version: 1, control: EXECUTION_SPEED, state: 0 }, koffi.sizeof(State));
      close(handle);
    };
  } catch (error) {
    console.error('Windows may slow the app down while another window is in front.', error);
    return () => undefined;
  }
}

/**
 * Windows 11 runs a program at a fraction of its speed as soon as another window is in front, and gives every program the
 * same share when the processor is full. The music drops out both times. A program that plays live has to say that it must
 * not be slowed down and that it goes first, for each of its processes. The separator is a program of its own and stays behind.
 */
export function keepFullSpeed(): void {
  const unthrottle = unthrottler();
  const ask = (): void => {
    for (const { pid } of app.getAppMetrics()) {
      unthrottle(pid);
      try { if (getPriority(pid) !== ABOVE_NORMAL) setPriority(pid, ABOVE_NORMAL); } catch { /* it has just ended */ }
    }
  };
  ask();
  // The process that plays the sound starts later than the window, and a window that is minimised and comes back may be set back to the usual.
  setInterval(ask, 2000).unref();
}
