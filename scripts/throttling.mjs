// What Windows was told about the speed of a process. Used by the package check and the endurance run.
import { constants, getPriority } from 'node:os';
import koffi from 'koffi';

const kernel = koffi.load('kernel32.dll');
const open = kernel.func('OpenProcess', 'void *', ['uint32', 'bool', 'uint32']);
const get = kernel.func('GetProcessInformation', 'bool', ['void *', 'int', 'void *', 'uint32']);
const close = kernel.func('CloseHandle', 'bool', ['void *']);

/** True when Windows was asked never to slow this process down, whichever window is in front, and to run it before others. */
export function keepsFullSpeed(pid) {
  const handle = open(0x1000, false, pid);
  if (!handle) return false;
  const state = Buffer.alloc(12);
  state.writeUInt32LE(1, 0);
  const ok = get(handle, 4, state, 12);
  close(handle);
  return ok && (state.readUInt32LE(4) & 1) === 1 && (state.readUInt32LE(8) & 1) === 0 && getPriority(pid) <= constants.priority.PRIORITY_ABOVE_NORMAL;
}
