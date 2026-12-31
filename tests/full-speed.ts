import koffi from 'koffi';

// Windows 11 runs programs without a window in front at a fraction of their speed, tests too. This process alone asks for its full speed.
if (process.platform === 'win32') {
  const kernel = koffi.load('kernel32.dll');
  const State = koffi.struct({ version: 'uint32', control: 'uint32', state: 'uint32' });
  const self: unknown = kernel.func('GetCurrentProcess', 'void *', [])();
  kernel.func('SetProcessInformation', 'bool', ['void *', 'int', koffi.pointer(State), 'uint32'])(self, 4, { version: 1, control: 1, state: 0 }, koffi.sizeof(State));
}
