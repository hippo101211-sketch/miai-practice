// Copies of each tile the player cannot see yet: 4 minus own hand, rivers, melds and dora indicators.
import type { TableState } from './table.ts';
import { kindOf } from './tiles.ts';

export const KINDS = ['1m','2m','3m','4m','5m','6m','7m','8m','9m','1p','2p','3p','4p','5p','6p','7p','8p','9p','1s','2s','3s','4s','5s','6s','7s','8s','9s','E','S','W','N','P','F','C'];

export function unseen(s: TableState): Record<string, number> {
  const left: Record<string, number> = Object.fromEntries(KINDS.map(k => [k, 4]));
  const see = (t: string) => { const k = kindOf(t); if (k in left) left[k]--; };
  s.hand.forEach(see);
  if (s.drawn) see(s.drawn);
  // A called tile is counted in the meld that took it.
  s.rivers.flat().filter(t => !t.called).forEach(t => see(t.pai));
  s.melds.flat().forEach(m => m.tiles.forEach(see));
  s.dora.forEach(see);
  return left;
}
