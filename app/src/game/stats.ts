// The player's own results, kept in this browser only.
import type { Reveal } from './driver.ts';
import type { TableState } from './table.ts';

export interface Stats { games: number; places: number[]; hands: number; wins: number; winPoints: number; dealIns: number; dealInPoints: number; riichi: number; calls: number }
const KEY = 'mj-stats-v1';
const EMPTY: Stats = { games: 0, places: [0, 0, 0, 0], hands: 0, wins: 0, winPoints: 0, dealIns: 0, dealInPoints: 0, riichi: 0, calls: 0 };

export function loadStats(): Stats {
  try { return { ...EMPTY, places: [0, 0, 0, 0], ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...EMPTY, places: [0, 0, 0, 0] }; }
}
const save = (s: Stats) => localStorage.setItem(KEY, JSON.stringify(s));
export const clearStats = () => localStorage.removeItem(KEY);

export function recordHand(r: Reveal, t: TableState) {
  const s = loadStats(), me = t.seat;
  s.hands++;
  if (t.riichi[me]) s.riichi++;
  if (t.melds[me].some(m => m.type !== 'ankan')) s.calls++;
  const hora = r.events.filter(e => e.type === 'hora');
  const delta = hora.reduce((a, h) => a + ((h.deltas as number[] | undefined)?.[me] ?? 0), 0);
  if (hora.some(h => h.actor === me)) { s.wins++; s.winPoints += delta; }
  else if (hora.some(h => h.target === me && h.actor !== h.target)) { s.dealIns++; s.dealInPoints -= delta; }
  save(s);
}

export function recordGame(scores: number[], me: number) {
  const s = loadStats();
  const place = [0, 1, 2, 3].sort((a, b) => scores[b] - scores[a] || a - b).indexOf(me);
  s.games++; s.places[place]++;
  save(s);
}
