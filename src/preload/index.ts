import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { API_NAMES, type StemProgress, type VibeBridge } from '@/shared/model';

const allowed = new Set<string>(API_NAMES);

const bridge: VibeBridge = {
  call: ((name: string, ...args: unknown[]) => {
    if (!allowed.has(name)) return Promise.reject(new Error(`Unknown call ${name}`));
    return ipcRenderer.invoke('vibe', name, args);
  }) as VibeBridge['call'],
  onStems(listener) {
    const handler = (_event: unknown, progress: StemProgress): void => listener(progress);
    ipcRenderer.on('stems', handler);
    return () => { ipcRenderer.removeListener('stems', handler); };
  },
  pathOf: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('vibe', bridge);
