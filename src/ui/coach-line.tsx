import { useEffect, useState, type ReactNode } from 'react';
import { useApp, useDesk } from './app';

/** The voice of the desk. The coach's last sentence stays until there is a new one, warnings from the desk come and go. */
export function CoachLine(): ReactNode {
  const app = useApp();
  const desk = useDesk();
  const [gone, setGone] = useState<object | null>(null);
  const { notice } = desk;
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setGone(notice), 3500 + notice.text.length * 45);
    return () => clearTimeout(timer);
  }, [notice]);
  const { hands, scene, phase } = app.lessons;
  const coach = phase === 'demo' && hands ? { text: hands.caption, tone: 'coach' } : scene?.line ? { text: scene.line.text, tone: `coach ${scene.line.tone}` } : null;
  const now = notice && notice !== gone ? notice : coach?.text ? coach : null;
  return <p className={`notice ${now?.tone ?? 'gone'}`} role="status" aria-live="polite">{now?.text ?? ''}</p>;
}
