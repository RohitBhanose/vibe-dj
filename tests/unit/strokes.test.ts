import { expect, test } from 'vitest';
import { Strokes, type Stroke } from '@/lessons/strokes';
import { makeDesk } from './sim';

/** Feeds a hand that moves with these speeds, each for so many ms, asked every 10 ms like a mouse. */
function hand(parts: [number, number, boolean?][]): { turns: number[]; strokes: Stroke[] } {
  const s = new Strokes();
  const turns: number[] = [];
  const strokes: Stroke[] = [];
  s.onTurn = (t) => turns.push(Math.round(t * 1000));
  s.onStroke = (x) => strokes.push(x);
  let time = 0;
  for (const [speed, ms, open = true] of parts) for (let left = ms; left > 0; left -= 10) { s.fader(open); s.feed(speed, time); time += 0.01; }
  s.release();
  return { turns, strokes };
}

test('a turn is the moment the record moves the other way', () => {
  const { turns, strokes } = hand([[1, 300], [-1, 300], [1, 300]]);
  expect(turns).toEqual([300, 600]);
  expect(strokes.map((s) => s.way)).toEqual([1, -1, 1]);
  expect(strokes[0]!.length).toBeCloseTo(0.3, 1);
});
test('a trembling hand is not a turn', () => { expect(hand([[1, 200], [-0.2, 30], [1, 200]]).turns).toEqual([]); });
test('a stop in the middle of a move is counted once, a hesitation is not', () => {
  expect(hand([[-1, 200], [0, 120], [-1, 200]]).strokes[0]!.stops).toBe(1);
  expect(hand([[-1, 200], [0, 30], [-1, 200]]).strokes[0]!.stops).toBe(0);
  expect(hand([[0, 200], [-1, 200], [0, 100]]).strokes[0]!.stops).toBe(0);
});
test('every closing of the fader is a cut', () => {
  const [stroke] = hand([[1, 100], [1, 60, false], [1, 60], [1, 60, false], [1, 60]]).strokes;
  expect(stroke).toMatchObject({ cuts: 2, heard: true });
  expect(hand([[1, 200, false]]).strokes[0]).toMatchObject({ cuts: 0, heard: false });
});
test('N cuts only the deck under his hand, so the beat goes on', () => {
  const { engine } = makeDesk();
  engine.setCrossfader(0.5);
  const [a, b] = [engine.level(0), engine.level(1)];
  engine.cutCrossfader(true, 1);
  expect([engine.level(0), engine.level(1)]).toEqual([a, 0]);
  engine.cutCrossfader(false);
  expect([engine.level(0), engine.level(1)]).toEqual([a, b]);
});
