import { useContext, useSyncExternalStore } from 'react';
import type { StemQueue } from '@/desk/stem-queue';
import { AppContext } from './app';

export function useStems(): StemQueue {
  const { stems } = useContext(AppContext)!;
  useSyncExternalStore(stems.subscribe, () => stems.version);
  return stems;
}
