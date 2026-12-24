// A detailed position as a link. Everything stays in the part after "#", which browsers do not send to any server.
import type { RiverEntry, OwnKan } from './position.ts';
import type { Setup } from '../ui/Situation.tsx';
import { KINDS } from './count.ts';

/** Rivers by position relative to us: 0 自分, 1 下家, 2 対面, 3 上家. A call's `by` is relative too. */
export interface Draft { rivers: RiverEntry[][]; hand: string[]; drawn: string | null; dora: string | null; kanDora: string[]; kansNow: OwnKan[]; answer: boolean }
export const emptyDraft: Draft = { rivers: [[], [], [], []], hand: [], drawn: null, dora: null, kanDora: [], kansNow: [], answer: false };

export function encodeShare(draft: Draft, setup: Setup): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, draft, setup }));
  return `#d=${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

const TILES = new Set([...KINDS, '5mr', '5pr', '5sr']);
const bad = (): never => { throw new Error('bad link'); };
const tile = (t: unknown): string => (typeof t === 'string' && TILES.has(t) ? t : bad());
const list = (x: unknown, max: number): unknown[] => (Array.isArray(x) && x.length <= max ? x : bad());
const oneOf = <T,>(x: unknown, all: readonly T[]): T => (all.includes(x as T) ? (x as T) : bad());
const int = (x: unknown, lo: number, hi: number): number => (Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi ? (x as number) : bad());
const kans = (x: unknown): OwnKan[] => list(x ?? [], 4).map(k => { const o = k as OwnKan; return { type: oneOf(o.type, ['ankan', 'kakan'] as const), kind: oneOf(o.kind, KINDS) }; });

/** Reads a link back, taking nothing from it that is not a tile, a number in range or a known word. */
export function decodeShare(hash: string): { draft: Draft; setup: Setup } | null {
  if (!hash.startsWith('#d=')) return null;
  try {
    const raw = atob(hash.slice(3).replace(/-/g, '+').replace(/_/g, '/'));
    const { draft: d, setup: s } = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, c => c.charCodeAt(0))));
    const rivers = list(d.rivers, 4).map(r => list(r, 30).map(x => {
      const e = x as RiverEntry;
      return { pai: tile(e.pai), tsumogiri: !!e.tsumogiri, riichi: !!e.riichi, kans: kans(e.kans),
        call: e.call ? { by: int(e.call.by, 0, 3), type: oneOf(e.call.type, ['chi', 'pon', 'daiminkan'] as const), consumed: list(e.call.consumed, 3).map(tile) } : null };
    }));
    if (rivers.length !== 4) return null;
    return {
      draft: { rivers, hand: list(d.hand, 13).map(tile), drawn: d.drawn === null ? null : tile(d.drawn), dora: d.dora === null ? null : tile(d.dora),
        kanDora: list(d.kanDora, 4).map(tile), kansNow: kans(d.kansNow), answer: !!d.answer },
      setup: { bakaze: oneOf(s.bakaze, ['E', 'S', 'W']), kyoku: int(s.kyoku, 1, 4), jikaze: int(s.jikaze, 0, 3), honba: int(s.honba, 0, 20), kyotaku: int(s.kyotaku, 0, 20),
        scores: list(s.scores, 4).map(v => int(v, -99900, 199900)), east: !!s.east },
    };
  } catch { return null; }
}
