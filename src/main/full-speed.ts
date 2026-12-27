import { app } from 'electron';
import koffi from 'koffi';

const SET_INFORMATION = 0x0200;
const POWER_THROTTLING = 4;
const EXECUTION_SPEED = 1;

/**
 * Windows 11 runs a program at a fraction of its speed as soon as another window is in front, and the music then drops
 * out. A program that plays live has to say that it must not be slowed down, for each of its processes.
 */
export function keepFullSpeed(): void {
  if (process.platform !== 'win32') return;
  try {
    const kernel = koffi.load('kernel32.dll');
    const State = koffi.struct({ version: 'uint32', control: 'uint32', state: 'uint32' });
    const open = kernel.func('OpenProcess', 'void *', ['uint32', 'bool', 'uint32']);
    const set = kernel.func('SetProcessInformation', 'bool', ['void *', 'int', koffi.pointer(State), 'uint32']);
    const close = kernel.func('CloseHandle', 'bool', ['void *']);
    const done = new Set<number>();
    const ask = (): void => {
      for (const { pid } of app.getAppMetrics()) {
        if (done.has(pid)) continue;
        const handle: unknown = open(SET_INFORMATION, false, pid);
        if (!handle) continue;
        if (set(handle, POWER_THROTTLING, { version: 1, control: EXECUTION_SPEED, state: 0 }, koffi.sizeof(State))) done.add(pid);
        close(handle);
      }
    };
    ask();
    // The process that plays the sound starts later than the window.
    setInterval(ask, 2000).unref();
  } catch (error) {
    console.error('Windows may slow the app down while another window is in front.', error);
  }
}
