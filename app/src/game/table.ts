// The table as one seat sees it, rebuilt from that seat's MJAI events.
import type { MjaiEvent } from '../ai/protocol.ts';
import { sortTiles } from './tiles.ts';

export interface RiverTile { pai: string; tsumogiri: boolean; riichi: boolean; called: boolean }
export interface Meld { type: string; tiles: string[]; from: number; called?: string }
export interface TableState {
  seat: number;
  bakaze: string; kyoku: number; honba: number; kyotaku: number; oya: number;
  scores: number[];
  dora: string[];
  left: number;
  hand: string[];
  drawn: string | null;
  rivers: RiverTile[][];
  melds: Meld[][];
  riichi: boolean[];
  handCounts: number[];
  lastDiscard: { actor: number; pai: string } | null;
  turnActor: number | null;
  /** Events of this hand (from start_kyoku), for the hint. */
  events: MjaiEvent[];
  over: boolean;
}

export function emptyTable(seat: number): TableState {
  return { seat, bakaze: 'E', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, scores: [25000, 25000, 25000, 25000], dora: [], left: 70,
    hand: [], drawn: null, rivers: [[], [], [], []], melds: [[], [], [], []], riichi: [false, false, false, false],
    handCounts: [13, 13, 13, 13], lastDiscard: null, turnActor: null, events: [], over: false };
}

function removeOne(hand: string[], t: string): string[] {
  const i = hand.indexOf(t);
  if (i >= 0) { const h = [...hand]; h.splice(i, 1); return h; }
  return hand;
}

export function applyEvents(st: TableState, events: MjaiEvent[]): TableState {
  let s = st;
  for (const e of events) s = apply(s, e);
  return s;
}

function apply(s: TableState, e: MjaiEvent): TableState {
  const me = s.seat;
  const a = e.actor as number;
  const n = { ...s, events: e.type === 'start_kyoku' ? [e] : [...s.events, e] };
  switch (e.type) {
    case 'start_kyoku': {
      const tehais = e.tehais as string[][];
      return { ...emptyTable(me), events: [e], bakaze: e.bakaze as string, kyoku: e.kyoku as number, honba: e.honba as number,
        kyotaku: e.kyotaku as number, oya: e.oya as number, scores: [...(e.scores as number[])], dora: [e.dora_marker as string],
        hand: sortTiles(tehais[me]), turnActor: e.oya as number };
    }
    case 'tsumo': {
      n.left = s.left - 1; n.turnActor = a;
      n.handCounts = s.handCounts.map((c, i) => (i === a ? c + 1 : c));
      if (a === me) n.drawn = e.pai as string;
      return n;
    }
    case 'dahai': {
      const pai = e.pai as string;
      n.rivers = s.rivers.map((r, i) => (i === a ? [...r, { pai, tsumogiri: !!e.tsumogiri, riichi: s.riichi[a] && !r.some(t => t.riichi) && pendingRiichi(s, a), called: false }] : r));
      n.handCounts = s.handCounts.map((c, i) => (i === a ? c - 1 : c));
      n.lastDiscard = { actor: a, pai };
      if (a === me) {
        if (s.drawn !== null && (e.tsumogiri || s.drawn === pai)) { n.drawn = null; }
        else { let h = removeOne(s.hand, pai); if (s.drawn !== null) h = sortTiles([...h, s.drawn]); n.hand = h; n.drawn = null; }
      }
      return n;
    }
    case 'reach':
      n.riichi = s.riichi.map((r, i) => (i === a ? true : r));
      return n;
    case 'reach_accepted':
      n.scores = s.scores.map((v, i) => (i === a ? v - 1000 : v));
      n.kyotaku = s.kyotaku + 1;
      return n;
    case 'chi': case 'pon': case 'daiminkan': {
      const consumed = e.consumed as string[];
      const target = e.target as number;
      n.rivers = s.rivers.map((r, i) => (i === target && r.length ? [...r.slice(0, -1), { ...r[r.length - 1], called: true }] : r));
      n.melds = s.melds.map((m, i) => (i === a ? [...m, { type: e.type, tiles: [...consumed, e.pai as string], from: target, called: e.pai as string }] : m));
      n.handCounts = s.handCounts.map((c, i) => (i === a ? c - consumed.length : c));
      if (a === me) { let h = s.hand; for (const t of consumed) h = removeOne(h, t); n.hand = h; }
      n.turnActor = a;
      return n;
    }
    case 'ankan': {
      const consumed = e.consumed as string[];
      n.melds = s.melds.map((m, i) => (i === a ? [...m, { type: 'ankan', tiles: consumed, from: a }] : m));
      n.handCounts = s.handCounts.map((c, i) => (i === a ? c - 4 : c));
      if (a === me) {
        let h = s.drawn !== null ? sortTiles([...s.hand, s.drawn]) : s.hand;
        for (const t of consumed) h = removeOne(h, t);
        n.hand = h; n.drawn = null;
      }
      return n;
    }
    case 'kakan': {
      const pai = e.pai as string;
      n.melds = s.melds.map((m, i) => (i === a ? m.map(x => (x.type === 'pon' && x.tiles.some(t => t.slice(0, 2) === pai.slice(0, 2)) ? { ...x, type: 'kakan', tiles: [...x.tiles, pai] } : x)) : m));
      n.handCounts = s.handCounts.map((c, i) => (i === a ? c - 1 : c));
      if (a === me) {
        let h = s.drawn !== null ? sortTiles([...s.hand, s.drawn]) : s.hand;
        n.hand = removeOne(h, pai); n.drawn = null;
      }
      return n;
    }
    case 'dora':
      n.dora = [...s.dora, e.dora_marker as string];
      return n;
    case 'hora': case 'ryukyoku': {
      const d = e.deltas as number[] | undefined;
      if (d) n.scores = s.scores.map((v, i) => v + (d[i] ?? 0));
      n.over = true;
      return n;
    }
    default:
      return n;
  }
}

// The discard right after a seat's `reach` is its riichi tile.
function pendingRiichi(s: TableState, a: number): boolean {
  const last = s.events[s.events.length - 1];
  return last?.type === 'reach' && last.actor === a;
}
