import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('vibe', { ready: true });
