// A detailed position as the player writes it down (rivers in order, calls, kans, riichi, our hand), turned into the MJAI
// events that lead to it, so Miai can be asked about it as if it had watched the hand.
import type { MjaiEvent } from '../ai/protocol.ts';
import { applyEvents, emptyTable } from './table.ts';
import { kindOf, sortTiles, tileJa } from './tiles.ts';

export type CallType = 'chi' | 'pon' | 'daiminkan';
/** A kan a seat makes in its own turn: four concealed tiles, or a tile added to its pon. */
export interface OwnKan { type: 'ankan' | 'kakan'; kind: string }

export interface RiverEntry {
  pai: string;
  tsumogiri: boolean;
  riichi: boolean;
  /** Called by this seat, with the tiles from its hand. */
  call: { by: number; type: CallType; consumed: string[] } | null;
  /** Kans this seat made in the same turn, before this discard. */
  kans?: OwnKan[];
}

export interface Position {
  bakaze: string; kyoku: number; honba: number;
  /** Sticks on the table now, riichi sticks of this hand included. */
  kyotaku: number;
  /** Scores now, by seat number (riichi sticks of this hand already paid). */
  scores: number[];
  me: number;
  dora: string;
  /** The indicators turned by kans, in order. */
  kanDora: string[];
  rivers: RiverEntry[][];
  /** Our concealed tiles now, without the drawn tile. */
  hand: string[];
  /** Our drawn tile, or right after our own chi or pon the one tile more we then hold; null when we answer a discard. */
  drawn: string | null;
  /** We are asked about the last discard, not about our own turn. */
  answer: boolean;
  /** Kans we have already made in the turn we are asked about. */
  kansNow: OwnKan[];
}

export const SEAT_NAMES = ['自分', '下家', '対面', '上家'];
export const relName = (p: Position, seat: number) => SEAT_NAMES[(seat - p.me + 4) % 4];

export interface Built { events: MjaiEvent[]; left: number; stage: Stage }

/** Four copies of a kind; a five has its red one. */
export const fourOf = (kind: string): string[] => [kind[0] === '5' && kind.length === 2 ? `${kind}r` : kind, kind, kind, kind];
/** What the caller shows from its hand for a pon or an open kan of this tile, every way there is. */
export function callWays(pai: string, type: 'pon' | 'daiminkan'): string[][] {
  const rest = fourOf(kindOf(pai));
  rest.splice(rest.indexOf(pai), 1);
  if (type === 'daiminkan') return [rest];
  return rest[0] === rest[1] ? [[rest[0], rest[1]]] : [[rest[1], rest[2]], [rest[0], rest[1]]];
}
/** The tile added to a pon: the one copy the pon does not show. */
function addedTile(p: Position, seat: number, kind: string): string {
  const e = p.rivers.flat().find(x => x.call?.by === seat && x.call.type === 'pon' && kindOf(x.pai) === kind);
  const rest = fourOf(kind);
  for (const t of e ? [e.pai, ...e.call!.consumed] : []) rest.splice(Math.max(0, rest.indexOf(t)), 1);
  return rest[0] ?? kind;
}
const kanTiles = (p: Position, seat: number, k: OwnKan) => (k.type === 'ankan' ? fourOf(k.kind) : [addedTile(p, seat, k.kind)]);
const kansOf = (p: Position, seat: number): OwnKan[] => [...p.rivers[seat].flatMap(e => e.kans ?? []), ...(seat === p.me ? p.kansNow : [])];

/** Every tile the position shows, for the four-copies check. */
export function shownTiles(p: Position): string[] {
  const out = [...p.hand, p.dora, ...p.kanDora];
  if (p.drawn) out.push(p.drawn);
  p.rivers.forEach((r, seat) => {
    for (const e of r) { out.push(e.pai); if (e.call) out.push(...e.call.consumed); }
    for (const k of kansOf(p, seat)) out.push(...kanTiles(p, seat, k));
  });
  return out.filter(Boolean);
}

export function meldCount(p: Position, seat: number): number {
  return p.rivers.flat().filter(e => e.call?.by === seat).length + kansOf(p, seat).filter(k => k.type === 'ankan').length;
}
export const kanCount = (p: Position) => p.rivers.flat().filter(e => e.call?.type === 'daiminkan').length + [0, 1, 2, 3].reduce((a, s) => a + kansOf(p, s).length, 0);

/** What is wrong with the position, or null. */
export function checkPosition(p: Position): string | null {
  const all = shownTiles(p);
  const byKind = new Map<string, number>();
  for (const t of all) byKind.set(kindOf(t), (byKind.get(kindOf(t)) ?? 0) + 1);
  for (const [k, n] of byKind) if (n > 4) return `${tileJa(k)}が${n}枚あります（4枚まで）。`;
  for (const r of ['5mr', '5pr', '5sr']) if (all.filter(t => t === r).length > 1) return `${tileJa(r)}が2枚あります。`;
  if (kanCount(p) > 4) return 'カンは4回までです。';
  const need = 13 - 3 * meldCount(p, p.me);
  if (p.hand.length !== need) return `手牌は${need}枚${p.answer ? '' : '＋1枚'}にしてください（今${p.hand.length}枚）。`;
  return null;
}

/** The events from the start of the hand up to our decision. Throws with a message the player can act on. */
export function buildPosition(p: Position): Built {
  const oya = p.kyoku - 1;
  const riichiSeats = p.rivers.map(r => r.some(e => e.riichi));
  const sticks = riichiSeats.filter(Boolean).length;
  const startScores = p.scores.map((v, s) => v + (riichiSeats[s] ? 1000 : 0));
  const startSticks = Math.max(0, p.kyotaku - sticks);
  const { steps, stage } = replay(p, oya);
  if (stage !== 'answer' && p.drawn === null) throw new Error(stage === 'cut' ? '鳴いた後の手牌を、もう1枚入れてください。' : 'ツモ牌を入れてください。');

  /** After its riichi a seat can only cut what it draws. */
  const isGiri = (seat: number, i: number, afterCall: boolean) =>
    !afterCall && (p.rivers[seat][i].tsumogiri || p.rivers[seat].slice(0, i).some(e => e.riichi));

  // Our own draws are not written down. A drawn cut names its draw and so does a kan; any other draw is taken to be a tile
  // we still hold later. What is left over is the hand we were dealt.
  const uses: { at: number; tile: string }[] = p.hand.map(tile => ({ at: Infinity, tile }));
  if (stage === 'cut') uses.push({ at: Infinity, tile: p.drawn! });
  const draws: { at: number; tile: string | null }[] = [];
  steps.forEach((st, at) => {
    if (st.kind === 'call') {
      const e = p.rivers[st.from][st.index];
      if (e.call!.by === p.me) uses.push(...e.call!.consumed.map(tile => ({ at, tile })));
      return;
    }
    if (st.seat !== p.me) return;
    if (st.kind === 'draw') {
      const next = steps[at + 1];
      if (next === undefined) draws.push({ at, tile: p.drawn });
      else if (next.kind === 'discard') draws.push({ at, tile: isGiri(p.me, next.index, next.afterCall) ? p.rivers[p.me][next.index].pai : null });
      else if (next.kind === 'kan') draws.push({ at, tile: kanTiles(p, p.me, next.kan).slice(-1)[0] });
    } else if (st.kind === 'kan') uses.push(...kanTiles(p, p.me, st.kan).map(tile => ({ at, tile })));
    else uses.push({ at, tile: p.rivers[p.me][st.index].pai });
  });
  if (stage === 'draw') uses.push({ at: Infinity, tile: p.drawn! });
  const take = (i: number) => { if (i < 0) throw new Error('自分の手牌・鳴き・捨て牌の枚数が合いません。'); return uses.splice(i, 1)[0].tile; };
  for (const d of draws) if (d.tile !== null) { let i = uses.findIndex(u => u.tile === d.tile && u.at > d.at && u.at !== Infinity); if (i < 0) i = uses.findIndex(u => u.tile === d.tile && u.at > d.at); take(i); }
  for (const d of [...draws].reverse()) if (d.tile === null) {
    let best = -1;
    uses.forEach((u, i) => { if (u.at > d.at && (best < 0 || u.at >= uses[best].at)) best = i; });
    d.tile = take(best);
  }
  if (uses.length !== 13) throw new Error('自分の手牌・鳴き・捨て牌の枚数が合いません。');

  const hidden = Array(13).fill('?');
  const events: MjaiEvent[] = [{
    type: 'start_kyoku', bakaze: p.bakaze, kyoku: p.kyoku, honba: p.honba, kyotaku: startSticks, oya, dora_marker: p.dora,
    scores: startScores, tehais: [0, 1, 2, 3].map(s => (s === p.me ? sortTiles(uses.map(u => u.tile)) : hidden)),
  }];
  let left = 70, turned = 0, due = 0;
  const reveal = () => {
    if (!p.kanDora[turned]) throw new Error('カンでめくれた新しいドラ表示牌も入れてください。');
    events.push({ type: 'dora', dora_marker: p.kanDora[turned++] });
  };
  steps.forEach((st, at) => {
    if (st.kind === 'draw') {
      left--;
      events.push({ type: 'tsumo', actor: st.seat, pai: st.seat === p.me ? draws.find(d => d.at === at)!.tile! : '?' });
    } else if (st.kind === 'kan') {
      // The indicator of an open or added kan waits for the next cut or kan; a concealed kan's is turned at once.
      const tiles = kanTiles(p, st.seat, st.kan);
      const waiting = due;
      if (st.kan.type === 'ankan') { events.push({ type: 'ankan', actor: st.seat, consumed: tiles }); due = waiting + 1; while (due > 0) { reveal(); due--; } }
      else {
        const pon = p.rivers.flat().find(x => x.call?.by === st.seat && x.call.type === 'pon' && kindOf(x.pai) === st.kan.kind)!;
        events.push({ type: 'kakan', actor: st.seat, pai: tiles[0], consumed: [...pon.call!.consumed, pon.pai] });
        while (due > 0) { reveal(); due--; }
        due = 1;
      }
    } else if (st.kind === 'discard') {
      const e = p.rivers[st.seat][st.index];
      if (e.riichi) events.push({ type: 'reach', actor: st.seat });
      while (due > 0) { reveal(); due--; }
      events.push({ type: 'dahai', actor: st.seat, pai: e.pai, tsumogiri: isGiri(st.seat, st.index, st.afterCall) });
      if (e.riichi && !e.call && at < steps.length - 1) events.push({ type: 'reach_accepted', actor: st.seat });
    } else {
      const e = p.rivers[st.from][st.index];
      if (e.riichi) events.push({ type: 'reach_accepted', actor: st.from });
      events.push({ type: e.call!.type, actor: e.call!.by, target: st.from, pai: e.pai, consumed: e.call!.consumed });
      if (e.call!.type === 'daiminkan') due++;
    }
  });
  if (left < 0) throw new Error('捨て牌が多すぎて山が足りません。');
  if (p.kanDora.length > turned) throw new Error(due > 0 ? 'このカンの新ドラは、牌を切るまでめくれません。最後のドラ表示牌を消してください。' : 'ドラ表示牌がカンの数より多いです。');
  return { events, left, stage };
}

/** What we are asked: our own turn after a draw, the cut right after our chi or pon, or the answer to a discard. */
export type Stage = 'draw' | 'cut' | 'answer';
type Step =
  | { kind: 'draw'; seat: number }
  | { kind: 'kan'; seat: number; kan: OwnKan }
  | { kind: 'discard'; seat: number; index: number; afterCall: boolean }
  | { kind: 'call'; from: number; index: number };

/** We called the last tile written down and have not cut yet. */
export function cutAfterCall(p: Position): boolean {
  try { return replay(p, p.kyoku - 1).stage === 'cut'; } catch { return false; }
}

/** The order of play the rivers imply: seats take turns from the dealer, and a call jumps the turn to the caller. */
function replay(p: Position, oya: number): { steps: Step[]; stage: Stage } {
  const steps: Step[] = [];
  const at = [0, 0, 0, 0];
  const open = [false, false, false, false];
  const pons: string[][] = [[], [], [], []];
  let actor = oya, afterCall = false, stage: Stage | null = null;
  const kan = (seat: number, k: OwnKan) => {
    if (afterCall) throw new Error('チー・ポンの直後にカンはできません。');
    if (k.type === 'kakan' && !pons[seat].includes(k.kind)) throw new Error(`${relName(p, seat)}は${tileJa(k.kind)}をポンしていないので、加槓できません。`);
    steps.push({ kind: 'kan', seat, kan: k }, { kind: 'draw', seat });
  };
  for (let guard = 0; guard < 200 && stage === null; guard++) {
    const river = p.rivers[actor];
    if (at[actor] >= river.length) {
      // The turn comes to a seat with nothing more written: this must be our decision.
      const last = steps[steps.length - 1];
      const done = [0, 1, 2, 3].every(s => at[s] >= p.rivers[s].length);
      if (actor === p.me && afterCall) stage = 'cut';
      else if (p.answer && last?.kind !== 'call') {
        if (done && last?.kind === 'discard' && last.seat !== p.me) stage = 'answer';
        else if (done) throw new Error('「他家の捨て牌に答える」には、最後の捨て牌が他家のものになるように入れてください。');
        else throw new Error(`${relName(p, actor)}の捨て牌が足りません（順番どおりなら次は${relName(p, actor)}が切る番です）。`);
      } else {
        if (actor !== p.me) throw new Error(`${relName(p, actor)}の捨て牌が足りません（順番どおりなら次は${relName(p, actor)}が切る番です）。`);
        steps.push({ kind: 'draw', seat: actor });
        for (const k of p.kansNow) kan(actor, k);
        stage = 'draw';
      }
      break;
    }
    const e = river[at[actor]];
    if (!afterCall) steps.push({ kind: 'draw', seat: actor });
    for (const k of e.kans ?? []) kan(actor, k);
    if (e.riichi && open[actor]) throw new Error(`${relName(p, actor)}は鳴いているので、リーチできません。`);
    steps.push({ kind: 'discard', seat: actor, index: at[actor], afterCall });
    at[actor]++;
    if (e.call) {
      const by = e.call.by;
      if (by === actor) throw new Error('自分の捨て牌は鳴けません。');
      if (e.call.type === 'chi' && by !== (actor + 1) % 4) throw new Error(`チーは${relName(p, actor)}の下家しかできません。`);
      if (p.rivers[by].slice(0, at[by]).some(x => x.riichi)) throw new Error(`${relName(p, by)}はリーチしているので、鳴けません。`);
      steps.push({ kind: 'call', from: actor, index: at[actor] - 1 });
      open[by] = true;
      if (e.call.type === 'pon') pons[by].push(kindOf(e.pai));
      // An open kan draws from the dead wall, so its turn goes on like any other.
      actor = by; afterCall = e.call.type !== 'daiminkan';
      continue;
    }
    actor = (actor + 1) % 4; afterCall = false;
  }
  for (let s = 0; s < 4; s++) if (at[s] < p.rivers[s].length) throw new Error(`${relName(p, s)}の捨て牌が、順番に対して多すぎます（あと${p.rivers[s].length - at[s]}枚）。`);
  if (p.kansNow.length && stage !== 'draw') throw new Error('自分のツモ番ではないので、今のカンを消してください。');
  return { steps, stage: stage ?? 'draw' };
}

/** The position at an earlier discard: what we were asked when another seat threw it, or before our own cut of it. */
export function backTo(p: Position, seat: number, index: number): Position {
  const { events } = buildPosition(p);
  const own = seat === p.me;
  let n = -1;
  let at = events.findIndex(e => e.type === 'dahai' && e.actor === seat && ++n === index);
  if (own) while (events[at - 1].type === 'reach' || events[at - 1].type === 'dora') { if (events[at - 1].type === 'dora' && events[at - 2].type === 'ankan') break; at--; }
  const past = events.slice(0, own ? at : at + 1);
  const t = applyEvents(emptyTable(p.me), past);
  const cut = past.filter(e => e.type === 'dahai');
  const rivers = p.rivers.map((r, s) => r.slice(0, cut.filter(e => e.actor === s).length));
  if (!own) rivers[seat][index] = { ...rivers[seat][index], call: null };
  const undone = p.rivers.map((r, s) => r.some(e => e.riichi) && !rivers[s].some(e => e.riichi));
  const last = past[past.length - 1];
  const hand = [...t.hand];
  const extra = own ? t.drawn ?? hand.pop()! : null;
  return {
    ...p, rivers, hand, drawn: extra, answer: !own && last.type === 'dahai', kansNow: own ? p.rivers[seat][index].kans ?? [] : [],
    kanDora: past.filter(e => e.type === 'dora').map(e => e.dora_marker as string),
    scores: p.scores.map((v, s) => v + (undone[s] ? 1000 : 0)), kyotaku: p.kyotaku - undone.filter(Boolean).length,
  };
}

/** The ways a seat can chi this tile, as the two tiles it shows; a run through a five can hold the red one. */
export function chiWays(pai: string): string[][] {
  const k = kindOf(pai);
  if (k.length !== 2 || !'mps'.includes(k[1])) return [];
  const n = Number(k[0]), s = k[1];
  const ways: number[][] = [[n - 2, n - 1], [n - 1, n + 1], [n + 1, n + 2]];
  return ways.filter(w => w.every(x => x >= 1 && x <= 9)).map(w => w.map(x => `${x}${s}`))
    .flatMap(w => (w.some(t => t[0] === '5') ? [w, w.map(t => (t[0] === '5' ? `${t}r` : t))] : [w]));
}
