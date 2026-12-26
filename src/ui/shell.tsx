import { useEffect, type ReactNode } from 'react';
import { DeskView } from '@/desk/view';
import { useApp } from './app';

export function Shell(): ReactNode {
  const app = useApp();
  useEffect(() => { void app.library.preparePractice(); }, [app]);
  return <DeskView name="Full desk" onLeave={null} />;
}
