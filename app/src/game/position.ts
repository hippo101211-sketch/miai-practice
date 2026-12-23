// A detailed position as the player writes it down (rivers in order, calls, riichi, our hand), turned into the MJAI events
// that lead to it, so Miai can be asked about it as if it had watched the hand.
import type { MjaiEvent } from '../ai/protocol.ts';
import { kindOf, sortTiles, tileJa } from './tiles.ts';

export interface RiverEntry {
  pai: string;
  tsumogiri: boolean;
  riichi: boolean;
  /** Called by this seat, with the tiles from its hand. */
  call: { by: number; type: 'chi' | 'pon'; consumed: string[] } | null;
}

export interface Position {
  bakaze: string; kyoku: number; honba: number;
  /** Sticks on the table now, riichi sticks of this hand included. */
  kyotaku: number;
  /** Scores now, by seat number (riichi sticks of this hand already paid). */
  scores: number[];
  me: number;
  dora: string;
  rivers: RiverEntry[][];
  /** Our concealed tiles now, without the drawn tile. */
  hand: string[];
  /** Our drawn tile when it is our turn; null when we answer the last discard. */
  drawn: string | null;
}

export const SEAT_NAMES = ['自分', '下家', '対面', '上家'];
export const relName = (p: Position, seat: number) => SEAT_NAMES[(seat - p.me + 4) % 4];

export interface Built { events: MjaiEvent[]; left: number }

/** Every tile the position shows, for the four-copies check. */
export function shownTiles(p: Position): string[] {
  const out = [...p.hand, p.dora];
  if (p.drawn) out.push(p.drawn);
  for (const r of p.rivers) for (const e of r) { out.push(e.pai); if (e.call) out.push(...e.call.consumed); }
  return out.filter(Boolean);
}

export function meldCount(p: Position, seat: number): number {
  return p.rivers.flat().filter(e => e.call?.by === seat).length;
}

/** What is wrong with the position, or null. */
export function checkPosition(p: Position): string | null {
  const all = shownTiles(p);
  const byKind = new Map<string, number>();
  for (const t of all) byKind.set(kindOf(t), (byKind.get(kindOf(t)) ?? 0) + 1);
  for (const [k, n] of byKind) if (n > 4) return `${tileJa(k)}が${n}枚あります（4枚まで）。`;
  for (const r of ['5mr', '5pr', '5sr']) if (all.filter(t => t === r).length > 1) return `${tileJa(r)}が2枚あります。`;
  const need = 13 - 3 * meldCount(p, p.me);
  if (p.hand.length !== need) return `手牌は${need}枚${p.drawn !== null ? '＋ツモ1枚' : ''}にしてください（今${p.hand.length}枚）。`;
  return null;
}

/** The events from the start of the hand up to our decision. Throws with a message the player can act on. */
export function buildPosition(p: Position): Built {
  const oya = p.kyoku - 1;
  const riichiSeats = p.rivers.map(r => r.some(e => e.riichi));
  const sticks = riichiSeats.filter(Boolean).length;
  const startScores = p.scores.map((v, s) => v + (riichiSeats[s] ? 1000 : 0));
  const startSticks = Math.max(0, p.kyotaku - sticks);

  // Our starting hand: what we hold now, plus what our calls took from it and the discard after each call.
  const myCalls: { consumed: string[] }[] = [];
  for (const r of p.rivers) for (const e of r) if (e.call?.by === p.me) myCalls.push(e.call);
  const afterCall = new Set<number>();
  // Which of our river tiles follow a call is found by replaying the turn order.
  const order = replay(p, oya);
  order.forEach(st => { if (st.kind === 'discard' && st.seat === p.me && st.afterCall) afterCall.add(st.index); });
  const start = [...p.hand, ...myCalls.flatMap(c => c.consumed), ...[...afterCall].map(i => p.rivers[p.me][i].pai)];
  if (start.length !== 13) throw new Error('自分の手牌・鳴き・捨て牌の枚数が合いません。');

  const hidden = Array(13).fill('?');
  const events: MjaiEvent[] = [{
    type: 'start_kyoku', bakaze: p.bakaze, kyoku: p.kyoku, honba: p.honba, kyotaku: startSticks, oya, dora_marker: p.dora,
    scores: startScores, tehais: [0, 1, 2, 3].map(s => (s === p.me ? sortTiles(start) : hidden)),
  }];
  let left = 70;
  for (const st of order) {
    if (st.kind === 'draw') {
      left--;
      const pai = st.seat === p.me ? (st.index < p.rivers[p.me].length ? p.rivers[p.me][st.index].pai : p.drawn!) : '?';
      events.push({ type: 'tsumo', actor: st.seat, pai });
    } else if (st.kind === 'discard') {
      const e = p.rivers[st.seat][st.index];
      if (e.riichi) events.push({ type: 'reach', actor: st.seat });
      // Our own draws are written as the tile we then cut, so our tsumogiri marks follow that.
      const tsumogiri = st.seat === p.me ? !st.afterCall : st.afterCall ? false : e.tsumogiri;
      events.push({ type: 'dahai', actor: st.seat, pai: e.pai, tsumogiri });
      if (e.riichi && !e.call) events.push({ type: 'reach_accepted', actor: st.seat });
    } else {
      const e = p.rivers[st.from][st.index];
      if (e.riichi) events.push({ type: 'reach_accepted', actor: st.from });
      events.push({ type: e.call!.type, actor: e.call!.by, target: st.from, pai: e.pai, consumed: e.call!.consumed });
    }
  }
  if (left < 0) throw new Error('捨て牌が多すぎて山が足りません。');
  return { events, left };
}

type Step =
  | { kind: 'draw'; seat: number; index: number }
  | { kind: 'discard'; seat: number; index: number; afterCall: boolean }
  | { kind: 'call'; from: number; index: number };

/** The order of play the rivers imply: seats take turns from the dealer, and a call jumps the turn to the caller. */
function replay(p: Position, oya: number): Step[] {
  const steps: Step[] = [];
  const at = [0, 0, 0, 0];
  let actor = oya, afterCall = false;
  for (let guard = 0; guard < 200; guard++) {
    const river = p.rivers[actor];
    if (at[actor] >= river.length) {
      // The turn comes to a seat with nothing more written: this must be our decision.
      if (p.drawn !== null) {
        if (actor !== p.me) throw new Error(`${relName(p, actor)}の捨て牌が足りません（順番どおりなら次は${relName(p, actor)}が切る番です）。`);
        if (afterCall) throw new Error('鳴いた直後はツモがありません。「他家の捨て牌に答える」にするか、鳴いた後の捨て牌を入れてください。');
        steps.push({ kind: 'draw', seat: actor, index: at[actor] });
        break;
      }
      // Answering a discard: the last thing that happened is someone else's discard.
      const last = steps[steps.length - 1];
      if (!last || last.kind !== 'discard' || last.seat === p.me) throw new Error('「他家の捨て牌に答える」には、最後の捨て牌が他家のものになるように入れてください。');
      break;
    }
    if (!afterCall) steps.push({ kind: 'draw', seat: actor, index: at[actor] });
    steps.push({ kind: 'discard', seat: actor, index: at[actor], afterCall });
    const e = river[at[actor]];
    at[actor]++;
    if (e.call) {
      if (e.call.by === actor) throw new Error('自分の捨て牌は鳴けません。');
      if (e.call.type === 'chi' && e.call.by !== (actor + 1) % 4) throw new Error(`チーは${relName(p, actor)}の下家しかできません。`);
      steps.push({ kind: 'call', from: actor, index: at[actor] - 1 });
      actor = e.call.by; afterCall = true;
      continue;
    }
    actor = (actor + 1) % 4; afterCall = false;
    if (p.drawn === null) {
      // Answering: stop once every river has been played out.
      if ([0, 1, 2, 3].every(s => at[s] >= p.rivers[s].length)) break;
    }
  }
  for (let s = 0; s < 4; s++) if (at[s] < p.rivers[s].length) throw new Error(`${relName(p, s)}の捨て牌が、順番に対して多すぎます（あと${p.rivers[s].length - at[s]}枚）。`);
  return steps;
}

/** The ways a seat can chi this tile, as the two tiles it shows. */
export function chiWays(pai: string): string[][] {
  const k = kindOf(pai);
  if (k.length !== 2 || !'mps'.includes(k[1])) return [];
  const n = Number(k[0]), s = k[1];
  const ways: number[][] = [[n - 2, n - 1], [n - 1, n + 1], [n + 1, n + 2]];
  return ways.filter(w => w.every(x => x >= 1 && x <= 9)).map(w => w.map(x => `${x}${s}`));
}
