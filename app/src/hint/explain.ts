// Practice hint (local modification): why Miai's pick is its pick, in words.
//
// Miai gives each option a chance (how often it plays it), an expected game worth (placement included), win chances by
// point tier and, for each held tile, deal-in chances. This file adds what a player reads by hand — shanten, ukeire,
// the shape a hand will wait on, dora and yaku left, the tile's safety against riichi — and then names the decision the
// way modern mahjong theory frames it: push or fold, efficiency or value, riichi or dama, call or wait. The theory
// notes are short paraphrases of widely published principles (statistics-based strategy books and Suphx's paper); the
// figures always come from Miai and this file's own counting.
// Ported to the browser app: Miai's figures come from Mikiri's outcome heads (win tiers, per-tile deal-in) instead of a review.
import type { StepAnalysisResult } from '../ai/protocol.ts';
import { kindOf } from '../game/tiles.ts';
import { plansOf, type MeldSet, type Plan } from './plan.ts';
import { blocksOf, FLOAT_NAMES, floatRank, improvements, isSet, isShape, oneShantenForm, safetyAgainst, safetyNotes, shapeName, shapeRank, twoSided, waitShape, type Block, type Form, type Safety } from './read.ts';

export interface MjaiEvent {
  type: string; actor?: number; target?: number; pai?: string; consumed?: string[];
  scores?: number[]; names?: string[]; dora_marker?: string; bakaze?: string; kyoku?: number; honba?: number; oya?: number;
  [key: string]: unknown;
}
interface ReviewOption { event: MjaiEvent; p: number; classes: number[]; reward: number | null }
interface ReviewDecision { options: ReviewOption[]; speculative_discards: ReviewOption[] }
interface HeldTile { pai: string; seats: number[][] }
const REWARD_UNIT = 100;
const TILE_ROWS = ['1m','2m','3m','4m','5m','6m','7m','8m','9m','1p','2p','3p','4p','5p','6p','7p','8p','9p','1s','2s','3s','4s','5s','6s','7s','8s','9s','E','S','W','N','P','F','C','5mr','5pr','5sr'];

/** What each style plays for: the finish bonuses in pt for places 1 to 4 (on top of the score difference from 25,000 in
 *  ten thousands), and the pt one unit of Miai's own value is worth. From Mikiri's bot catalogue and its scoring rule. */
export const STYLES: Record<string, { name: string; places: number[]; unit: number }> = {
  A: { name: 'トップ狙い', places: [45, 0, -15, -30], unit: 12500 * 16 / 15000 },
  B: { name: 'バランス', places: [45, 15, -15, -45], unit: 12500 * 19 / 15000 },
  C: { name: 'ラス回避', places: [30, 15, 0, -45], unit: 12500 * 16 / 15000 },
};
const VALUE_RANGE = [-6, 9];

/** What Miai expects of the whole game after each option, in the style's pt: its value of the position, moved by how much
 *  more or less than its average choice it likes the option. The same rule as Miai's own viewer. */
function expectedPt(r: StepAnalysisResult, bot: string): (number | null)[] {
  const style = STYLES[bot];
  // The policy must be whole: with options missing the average choice cannot be told.
  const whole = r.top_k.reduce((a, c) => a + c.prob, 0) > 0.999;
  if (!style || !r.value_probs?.length || !whole) return r.top_k.map(() => null);
  const n = r.value_probs.length, [lo, hi] = VALUE_RANGE;
  const value = r.value_probs.reduce((a, p, i) => a + p * (lo + (hi - lo) * i / (n - 1)), 0);
  const top = Math.max(...r.top_k.map(c => c.logit));
  const norm = Math.log(r.top_k.reduce((a, c) => a + Math.exp(c.logit - top), 0));
  const logp = r.top_k.map(c => c.logit - top - norm);
  const mean = logp.reduce((a, x) => a + Math.exp(x) * x, 0);
  return logp.map(x => (value + r.temperature! * (x - mean)) * style.unit);
}

/** Miai's answer at a decision as the explanation reads it: options (a riichi folded into one option with its discards) and deal-in per tile. */
export function fromMiai(r: StepAnalysisResult, bot = ''): { decision: ReviewDecision; tiles: HeldTile[] } | null {
  if (!r.top_k.length) return null;
  const scale = (o: number[] | undefined) => (o ?? []).map(x => x * 10000);
  const pt = expectedPt(r, bot);
  const options: ReviewOption[] = [];
  const reach: ReviewOption[] = [];
  r.top_k.forEach((c, i) => {
    const m = (c.mjai ?? { type: 'none' }) as MjaiEvent;
    const o = { p: c.prob, classes: scale(c.outcome), reward: pt[i] === null ? null : pt[i]! * REWARD_UNIT };
    if (m.type === 'reach_dahai') { reach.push({ event: { type: 'dahai', actor: m.actor, pai: m.pai }, ...o }); return; }
    // A tile held and also drawn is one choice to the player: its chances add up.
    const same = m.type === 'dahai' ? options.find(x => x.event.type === 'dahai' && x.event.pai === m.pai) : undefined;
    if (!same) { options.push({ event: m, ...o }); return; }
    const w = same.p + o.p > 0 ? o.p / (same.p + o.p) : 0;
    same.classes = same.classes.map((x, k) => x * (1 - w) + (o.classes[k] ?? 0) * w);
    if (same.reward !== null && o.reward !== null) same.reward = same.reward * (1 - w) + o.reward * w;
    same.p += o.p;
  });
  reach.sort((a, b) => b.p - a.p);
  if (reach.length) options.push({ event: { type: 'reach', actor: reach[0].event.actor }, p: reach.reduce((a, o) => a + o.p, 0), classes: reach[0].classes, reward: reach[0].reward });
  options.sort((a, b) => b.p - a.p);
  const tiles: HeldTile[] = [];
  const td = r.tile_danger;
  if (td) {
    for (let t = 0; t < td.physical_tiles && t < TILE_ROWS.length; t++) {
      const seats: number[][] = [];
      for (let o = 0; o < td.opponents; o++) {
        const base = (t * td.opponents + o) * td.classes;
        seats.push(td.probs.slice(base + 1, base + td.classes).map(x => x * 10000));
      }
      tiles.push({ pai: TILE_ROWS[t], seats });
    }
  }
  return { decision: { options, speculative_discards: reach }, tiles };
}

const UNIT = 10000;
const POINT_TIERS = [1000, 2000, 4000, 8000, 12000, 18000];
const HONOURS = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];
const HONOUR_NAMES = ['東', '南', '西', '北', '白', '發', '中'];
const SUIT_NAMES: Record<string, string> = { m: '萬', p: '筒', s: '索' };
const TERMINALS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

// ----- tiles -----

/** A tile's kind index: 0–8 man, 9–17 pin, 18–26 sou, 27–33 E S W N P F C; -1 for a hidden or empty tile. */
export function indexOf(name: string): number {
  if (!name) return -1;
  const kind = kindOf(name);
  const honour = HONOURS.indexOf(kind);
  if (honour >= 0) return 27 + honour;
  const suit = 'mps'.indexOf(kind[1]);
  const n = Number(kind[0]);
  return suit < 0 || !(n >= 1 && n <= 9) ? -1 : suit * 9 + n - 1;
}

export function nameOfIndex(i: number): string {
  return i >= 27 ? HONOURS[i - 27] : `${(i % 9) + 1}${'mps'[Math.floor(i / 9)]}`;
}

/** A tile as a Japanese player names it: 5萬, 赤5筒, 東. */
export function tileText(name: string): string {
  const kind = kindOf(name);
  const honour = HONOURS.indexOf(kind);
  if (honour >= 0) return HONOUR_NAMES[honour];
  return `${name.endsWith('r') ? '赤' : ''}${kind[0]}${SUIT_NAMES[kind[1]] ?? kind[1]}`;
}
const kindText = (i: number) => tileText(nameOfIndex(i));

function counts(tiles: readonly string[]): number[] {
  const c = Array(34).fill(0) as number[];
  for (const tile of tiles) { const i = indexOf(tile); if (i >= 0) c[i]++; }
  return c;
}

/** The tile a dora indicator points at. */
export function doraOf(indicator: number): number {
  if (indicator < 27) return Math.floor(indicator / 9) * 9 + ((indicator % 9) + 1) % 9;
  if (indicator <= 30) return 27 + ((indicator - 27 + 1) % 4);
  return 31 + ((indicator - 31 + 1) % 3);
}

// ----- shanten -----

let memo = new Map<string, number>();

/** One suit on its own: for each number of sets, the most partial shapes beside them, without and with a pair set aside
 *  as the head (-1 where impossible). Suits never mix, so each is worked out once and remembered. */
const suits = new Map<string, [number[], number[]]>();

function suitTable(c: readonly number[], from: number, size: number): [number[], number[]] {
  const t = c.slice(from, from + size);
  const key = size + t.join('');
  const known = suits.get(key);
  if (known) return known;
  const run = size === 9;
  const out: [number[], number[]] = [[-1, -1, -1, -1, -1], [-1, -1, -1, -1, -1]];
  const scan = (from2: number, sets: number, partials: number, head: 0 | 1): void => {
    let i = from2;
    while (i < size && t[i] === 0) i++;
    if (i >= size) { if (partials > out[head][sets]) out[head][sets] = partials; return; }
    const take = (ks: number[], ds: number, dp: number, h: 0 | 1 = head) => {
      for (const k of ks) t[k]--;
      if (ks.every(k => t[k] >= 0)) scan(i, sets + ds, partials + dp, h);
      for (const k of ks) t[k]++;
    };
    if (t[i] >= 3) take([i, i, i], 1, 0);
    if (run && i <= 6) take([i, i + 1, i + 2], 1, 0);
    if (t[i] >= 2) { take([i, i], 0, 1); if (head === 0) take([i, i], 0, 0, 1); }
    if (run && i <= 7) take([i, i + 1], 0, 1);
    if (run && i <= 6) take([i, i + 2], 0, 1);
    take([i], 0, 0);
  };
  scan(0, 0, 0, 0);
  if (suits.size > 50000) suits.clear();
  suits.set(key, out);
  return out;
}

function regularShanten(c: number[], melds: number): number {
  let acc: [number[], number[]] = [[0, -1, -1, -1, -1], [-1, -1, -1, -1, -1]];
  for (const [from, size] of [[0, 9], [9, 9], [18, 9], [27, 7]]) {
    const t = suitTable(c, from, size);
    const next: [number[], number[]] = [[-1, -1, -1, -1, -1], [-1, -1, -1, -1, -1]];
    for (const [h, x, y] of [[0, 0, 0], [1, 1, 0], [1, 0, 1]]) {
      for (let i = 0; i <= 4; i++) {
        if (acc[x][i] < 0) continue;
        for (let j = 0; i + j <= 4; j++) if (t[y][j] >= 0) next[h][i + j] = Math.max(next[h][i + j], acc[x][i] + t[y][j]);
      }
    }
    acc = next;
  }
  let best = 8;
  for (const h of [0, 1]) for (let n = 0; n <= 4; n++) {
    if (acc[h][n] < 0) continue;
    const sets = Math.min(4, n + melds);
    best = Math.min(best, 8 - 2 * sets - Math.min(acc[h][n], 4 - sets) - h);
  }
  return best;
}

function sevenPairsShanten(c: number[]): number {
  let pairs = 0;
  let kinds = 0;
  for (const n of c) { if (n > 0) kinds++; if (n >= 2) pairs++; }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

function thirteenOrphansShanten(c: number[]): number {
  let kinds = 0;
  let pair = 0;
  for (const i of TERMINALS) { if (c[i] > 0) kinds++; if (c[i] >= 2) pair = 1; }
  return 13 - kinds - pair;
}

/** Shanten of a concealed part with `melds` called sets beside it: -1 for a complete hand, 0 for tenpai. */
export function shanten(c: number[], melds: number): number {
  const key = c.join('') + melds;
  const known = memo.get(key);
  if (known !== undefined) return known;
  const regular = regularShanten(c, melds);
  const s = melds > 0 ? regular : Math.min(regular, sevenPairsShanten(c), thirteenOrphansShanten(c));
  memo.set(key, s);
  return s;
}

/** The kinds that bring a 13-tile part one step closer, and how many of each are still unseen. */
export function ukeire(c: number[], melds: number, visible: number[]): { s: number; tiles: { i: number; left: number }[]; total: number } {
  const s = shanten(c, melds);
  const tiles: { i: number; left: number }[] = [];
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 4) continue;
    c[i]++;
    const better = shanten(c, melds) < s;
    c[i]--;
    if (better) tiles.push({ i, left: Math.max(0, 4 - visible[i]) });
  }
  return { s, tiles, total: tiles.reduce((a, t) => a + t.left, 0) };
}

/** For a 1-shanten part: of the tiles that make tenpai, the share that leaves a strong wait (two kinds+, 5+ unseen). */
export function goodShapeShare(c: number[], melds: number, visible: number[], accept: { i: number; left: number }[]): number | null {
  let good = 0;
  let all = 0;
  for (const { i, left } of accept) {
    if (left === 0) continue;
    c[i]++;
    const seen = [...visible];
    seen[i]++;
    let best = 0;
    let bestKinds = 0;
    for (let j = 0; j < 34; j++) {
      if (c[j] === 0) continue;
      c[j]--;
      if (shanten(c, melds) === 0) {
        const waits = ukeire(c, melds, seen);
        if (waits.total > best || (waits.total === best && waits.tiles.length > bestKinds)) { best = waits.total; bestKinds = waits.tiles.length; }
      }
      c[j]++;
    }
    c[i]--;
    all += left;
    if (bestKinds >= 2 && best >= 5) good += left;
  }
  return all === 0 ? null : good / all;
}

// ----- the table -----

export interface Table {
  /** The viewer's concealed tiles, the drawn tile included. */
  hand: string[];
  melds: number;
  /** The viewer's called tiles, for dora and tanyao. */
  meldTiles: string[];
  /** The viewer's melds as kinds, for reading which yaku the hand aims at. */
  meldSets: MeldSet[];
  /** Every copy the viewer can see: its own hand and melds, all rivers and calls, the dora indicators. */
  visible: number[];
  /** Opponents in riichi, absolute seats, and for each the kinds that are safe against it (genbutsu). */
  riichi: { seat: number; safe: Set<number>; dealer: boolean; early: number[]; declared: number }[];
  /** Opponents with two or more calls. */
  callers: number[];
  seat: number;
  players: number;
  dora: number[];
  /** The viewer's own discards so far: the turn. */
  turn: number;
  roundWind: number;
  seatWind: number;
  dealer: boolean;
  round: string;
  /** Viewer's place (1-based) and points at the start of the hand, riichi sticks taken off. */
  place: number | null;
  points: number | null;
  allLast: boolean;
  /** The hand before all-last (South 3 in a four-player game). */
  lastTwo: boolean;
  /** Everyone's points now, sticks on the table and honba, for what an all-last hand needs. */
  scores: number[] | null;
  kyotaku: number;
  honba: number;
  oya: number;
  /** Kinds in the viewer's own river: a wait on one is furiten. */
  ownRiver: Set<number>;
}

/** The table at the end of a position's events, as the viewer sees it. */
export function readTable(events: readonly MjaiEvent[], seat: number, hand: string[]): Table {
  let start = events.length - 1;
  while (start > 0 && events[start].type !== 'start_kyoku') start--;
  const kyoku: MjaiEvent = events[start] ?? { type: 'start_kyoku' };
  const startGame = events.find(e => e.type === 'start_game');
  const players = kyoku.scores?.length ?? startGame?.names?.length ?? 4;
  const seen: string[] = [...hand];
  const meldTiles: string[] = [];
  const meldSets: MeldSet[] = [];
  const indicators: string[] = [];
  const rivers: number[][] = Array.from({ length: players }, () => []);
  const riichiSeats: number[] = [];
  const after = new Map<number, Set<number>>();
  const declared = new Map<number, { early: number[]; declared: number }>();
  const callCount = Array(players).fill(0) as number[];
  const scores = kyoku.scores ? [...kyoku.scores] : null;
  let melds = 0;
  let turn = 0;
  if (kyoku.dora_marker) { seen.push(kyoku.dora_marker); indicators.push(kyoku.dora_marker); }
  let pendingRiichi: number | null = null;
  for (const e of events.slice(start + 1)) {
    if (e.type === 'dahai' && e.pai && e.actor !== undefined) {
      seen.push(e.pai);
      const i = indexOf(e.pai);
      rivers[e.actor]?.push(i);
      for (const set of after.values()) set.add(i);
      if (e.actor === seat) turn++;
      if (pendingRiichi === e.actor) {
        riichiSeats.push(e.actor); after.set(e.actor, new Set()); pendingRiichi = null;
        const river = rivers[e.actor] ?? [];
        declared.set(e.actor, { early: river.slice(0, Math.min(6, river.length - 1)), declared: i });
      }
    }
    if (e.type === 'dora' && e.dora_marker) { seen.push(e.dora_marker); indicators.push(e.dora_marker); }
    if (e.type === 'reach' && e.actor !== undefined) pendingRiichi = e.actor;
    if (e.type === 'reach_accepted' && e.actor !== undefined && scores) scores[e.actor] -= 1000;
    if (['chi', 'pon', 'daiminkan', 'ankan'].includes(e.type)) {
      // A called tile is already counted in its river.
      seen.push(...(e.consumed ?? []));
      if (e.actor !== undefined) callCount[e.actor]++;
      if (e.actor === seat) {
        melds++; meldTiles.push(...(e.consumed ?? []), ...(e.pai ? [e.pai] : []));
        meldSets.push({ type: e.type, kinds: [...(e.consumed ?? []), ...(e.pai ? [e.pai] : [])].map(indexOf).filter(i => i >= 0) });
      }
    }
    if (e.type === 'kakan' && e.pai) {
      seen.push(e.pai);
      if (e.actor === seat) { meldTiles.push(e.pai); const m = meldSets.find(x => x.type === 'pon' && x.kinds.includes(indexOf(e.pai!))); if (m) { m.type = 'kakan'; m.kinds.push(indexOf(e.pai)); } }
    }
  }
  const oya = kyoku.oya ?? 0;
  const riichi = riichiSeats.filter(s => s !== seat).map(s => ({
    seat: s, dealer: s === oya, safe: new Set([...(rivers[s] ?? []), ...(after.get(s) ?? [])]),
    early: declared.get(s)?.early ?? [], declared: declared.get(s)?.declared ?? -1,
  }));
  const bakaze = Math.max(0, HONOURS.indexOf(kyoku.bakaze ?? 'E'));
  const kyokuNo = kyoku.kyoku ?? 1;
  const order = (s: number) => (s - oya + players) % players;
  const place = scores === null ? null
    : 1 + scores.filter((v, s) => v > scores[seat] || (v === scores[seat] && order(s) < order(seat))).length;
  return {
    hand, melds, meldTiles, meldSets, visible: counts(seen), riichi, seat, players,
    callers: callCount.map((n, s) => (s !== seat && n >= 2 ? s : -1)).filter(s => s >= 0),
    dora: indicators.map(t => indexOf(t)).filter(i => i >= 0).map(doraOf),
    turn, roundWind: 27 + bakaze, seatWind: 27 + order(seat), dealer: seat === oya,
    round: `${['東', '南', '西', '北'][bakaze]}${kyokuNo}局${kyoku.honba ? ` ${kyoku.honba}本場` : ''}`,
    place, points: scores === null ? null : scores[seat],
    allLast: bakaze >= 1 && kyokuNo === players, lastTwo: bakaze >= 1 && kyokuNo === players - 1,
    scores, kyotaku: Number(kyoku.kyotaku ?? 0) + riichiSeats.length, honba: Number(kyoku.honba ?? 0), oya, ownRiver: new Set(rivers[seat] ?? []),
  };
}

// ----- reading one choice -----

export interface Leave {
  shanten: number;
  ukeire: number;
  ukeireKinds: number[];
  /** Tenpai: the wait. */
  waitKinds: number[];
  /** 1-shanten: the share of tenpai draws that wait well. */
  goodShape: number | null;
  dora: number;
  tanyao: boolean;
  /** Honour pairs or triplets that are yaku: 役牌. */
  yakuhai: number;
  /** The 13-tile part and the melds beside it. */
  part: number[];
  melds: number;
}

interface Discard {
  kind: number;
  /** No other tile of its suit within two steps, or a single honour. */
  isolated: boolean;
  dora: boolean;
  safety: Safety[];
}

export interface OptionLine {
  label: string;
  type: string;
  /** How often Miai plays it, 0–1. */
  p: number;
  /** Expected game worth against Miai's pick, in the game end's points; null for the pick itself. */
  worth: number | null;
  /** Miai's expected final points of the game after this choice, on its style's scale. */
  pt: number | null;
  win: number | null;
  /** Miai's average points when this choice wins, and its chance of mangan or more given a win. */
  winPoints: number | null;
  mangan: number | null;
  dealIn: number | null;
  /** Average points lost when this very discard deals in. */
  dealInPoints: number | null;
  /** Average points lost when the hand ends in the viewer's own deal-in, from Miai's outcome tiers. */
  lossPoints: number | null;
  /** How Miai sees the hand ending after this choice. */
  ends: Ends | null;
  shanten: number | null;
  ukeire: number | null;
  ukeireTiles: string[];
  leave: Leave | null;
  discard: Discard | null;
}

function leaveOf(c: number[], table: Table, removedRed: boolean): Leave {
  const accept = ukeire(c, table.melds, table.visible);
  const all = [...c];
  for (const t of table.meldTiles) { const i = indexOf(t); if (i >= 0) all[i]++; }
  let dora = 0;
  for (const d of table.dora) dora += all[d];
  dora += [...table.hand, ...table.meldTiles].filter(t => t.endsWith('r')).length - (removedRed ? 1 : 0);
  const tanyao = TERMINALS.every(i => all[i] === 0);
  const yakuhai = [31, 32, 33, table.roundWind, table.seatWind].filter((i, k, list) => list.indexOf(i) === k && all[i] >= 2).length;
  return {
    shanten: accept.s, ukeire: accept.total, ukeireKinds: accept.tiles.map(t => t.i),
    waitKinds: accept.s === 0 ? accept.tiles.filter(t => t.left > 0).map(t => t.i) : [],
    goodShape: accept.s === 1 ? goodShapeShare(c, table.melds, table.visible, accept.tiles) : null,
    dora, tanyao, yakuhai, part: [...c], melds: table.melds,
  };
}

function safetyOf(kind: number, table: Table): Safety[] {
  return table.riichi.map(({ safe }) => safetyAgainst(kind, safe, table.visible));
}

function discardOf(pai: string, c: number[], table: Table): Discard {
  const kind = indexOf(pai);
  let isolated = c[kind] === 1;
  if (isolated && kind < 27) {
    const pos = kind % 9;
    for (let d = -2; d <= 2; d++) if (d !== 0 && pos + d >= 0 && pos + d <= 8 && c[kind + d] > 0) isolated = false;
  }
  return { kind, isolated, dora: table.dora.includes(kind), safety: safetyOf(kind, table) };
}

function optionLabel(o: ReviewOption, speculative: readonly ReviewOption[]): string {
  const e = o.event;
  switch (e.type) {
    case 'dahai': return `${tileText(e.pai!)} 切り`;
    case 'reach': return speculative[0]?.event.pai ? `リーチ（${tileText(speculative[0].event.pai)} 切り）` : 'リーチ';
    case 'chi': return `チー（${tileText(e.pai!)}）`;
    case 'pon': return `ポン（${tileText(e.pai!)}）`;
    case 'daiminkan': return `カン（${tileText(e.pai!)}）`;
    case 'ankan': return `暗槓（${tileText(e.consumed?.[0] ?? '')}）`;
    case 'kakan': return `加槓（${tileText(e.pai!)}）`;
    case 'hora': return e.actor === e.target ? 'ツモ和了' : 'ロン和了';
    case 'ryukyoku': return '九種九牌で流局';
    case 'kita': return '北抜き';
    case 'none': return '鳴かない（スルー）';
    default: return e.type;
  }
}

function dealInOf(pai: string | undefined, tiles: readonly HeldTile[]): number | null {
  if (pai === undefined) return null;
  const tile = tiles.find(t => t.pai === pai) ?? tiles.find(t => kindOf(t.pai) === kindOf(pai));
  return tile === undefined ? null : tile.seats.flat().reduce((a, b) => a + b, 0) / UNIT;
}

/** The way the hand ends, 0–1 each. Miai's 32 outcome classes, their meaning checked against self-play results. */
export interface Ends { riichiWin: number; damaWin: number; openWin: number; draw: number; tsumoLoss: number; sideRon: number; dealIn: number }

function endsOf(o: ReviewOption): Ends | null {
  if (o.classes.length < 32) return null;
  const sum = (a: number, b: number) => o.classes.slice(a, b).reduce((x, y) => x + y, 0) / UNIT;
  return { riichiWin: sum(0, 6), damaWin: sum(6, 12), openWin: sum(12, 18), draw: sum(18, 19), tsumoLoss: sum(19, 25), sideRon: sum(25, 26), dealIn: sum(26, 32) };
}

function dealInPointsOf(pai: string | undefined, tiles: readonly HeldTile[]): number | null {
  const tile = pai === undefined ? undefined : tiles.find(t => t.pai === pai) ?? tiles.find(t => kindOf(t.pai) === kindOf(pai));
  if (!tile) return null;
  const tiers = POINT_TIERS.map((_, k) => tile.seats.reduce((a, seat) => a + (seat[k] ?? 0), 0));
  const all = tiers.reduce((a, b) => a + b, 0);
  return all <= 0 ? null : tiers.reduce((a, x, k) => a + x * POINT_TIERS[k], 0) / all;
}

function lossPointsOf(o: ReviewOption): number | null {
  if (o.classes.length < 32) return null;
  const tiers = o.classes.slice(26, 32);
  const all = tiers.reduce((a, b) => a + b, 0);
  return all <= 0 ? null : tiers.reduce((a, x, k) => a + x * POINT_TIERS[k], 0) / all;
}

function winFigures(o: ReviewOption): { win: number | null; winPoints: number | null; mangan: number | null } {
  if (o.classes.length < 18) return { win: null, winPoints: null, mangan: null };
  const tiers = POINT_TIERS.map((_, k) => (o.classes[k] + o.classes[6 + k] + o.classes[12 + k]) / UNIT);
  const win = tiers.reduce((a, b) => a + b, 0);
  if (win <= 0.001) return { win, winPoints: null, mangan: null };
  return {
    win,
    winPoints: tiers.reduce((a, chance, k) => a + chance * POINT_TIERS[k], 0) / win,
    mangan: tiers.slice(3).reduce((a, b) => a + b, 0) / win,
  };
}


/** One option's line: Miai's figures, and what the hand looks like after it. */
function lineOf(o: ReviewOption, pick: ReviewOption, decision: ReviewDecision, tiles: readonly HeldTile[], table: Table): OptionLine {
  const type = o.event.type;
  const discardPai = type === 'dahai' ? o.event.pai
    : type === 'reach' ? decision.speculative_discards[0]?.event.pai : undefined;
  const c = counts(table.hand);
  let leave: Leave | null = null;
  let discard: Discard | null = null;
  if (discardPai !== undefined) {
    const i = indexOf(discardPai);
    if (i >= 0 && c[i] > 0) {
      discard = discardOf(discardPai, c, table);
      c[i]--;
      leave = leaveOf(c, table, discardPai.endsWith('r'));
    }
  } else if ((type === 'chi' || type === 'pon') && o.event.consumed) {
    // After a call the hand discards again: read the best leave it can reach.
    for (const t of o.event.consumed) { const i = indexOf(t); if (i >= 0) c[i]--; }
    const called: Table = { ...table, melds: table.melds + 1, meldTiles: [...table.meldTiles, ...o.event.consumed, o.event.pai ?? ''] };
    let best: Leave | null = null;
    for (let j = 0; j < 34; j++) {
      if (c[j] === 0) continue;
      c[j]--;
      const l = leaveOf(c, called, false);
      if (best === null || l.shanten < best.shanten || (l.shanten === best.shanten && l.ukeire > best.ukeire)) best = l;
      c[j]++;
    }
    leave = best;
  } else if (type === 'none' && table.hand.length % 3 === 1) {
    leave = leaveOf(c, table, false);
  }
  const figures = winFigures(o);
  return {
    label: optionLabel(o, decision.speculative_discards),
    type,
    p: o.p,
    worth: o === pick || o.reward === null || pick.reward === null ? null : (o.reward - pick.reward) / REWARD_UNIT,
    pt: o.reward === null ? null : o.reward / REWARD_UNIT,
    ...figures,
    dealIn: dealInOf(discardPai, tiles),
    dealInPoints: dealInPointsOf(discardPai, tiles),
    lossPoints: lossPointsOf(o),
    ends: endsOf(o),
    shanten: type === 'hora' ? -1 : leave?.shanten ?? null,
    ukeire: leave?.ukeire ?? null,
    ukeireTiles: (leave === null ? [] : leave.shanten === 0 ? leave.waitKinds : leave.ukeireKinds).map(kindText),
    leave,
    discard,
  };
}

export const shantenText = (s: number | null): string => (s === null ? '—' : s < 0 ? '和了' : s === 0 ? 'テンパイ' : `${s}向聴`);

/** Merge a red five with its plain copies: the same kind is one choice. */
function distinct(options: readonly ReviewOption[]): ReviewOption[] {
  const seen = new Set<string>();
  return options.filter(o => {
    const key = o.event.type === 'dahai' ? `d:${kindOf(o.event.pai!)}` : JSON.stringify([o.event.type, o.event.pai, o.event.consumed]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ----- the explanation -----

export type Topic = '狙い' | '構造' | '牌理' | '打点' | '期待値' | '守備' | '押し引き' | '鳴き' | '点棒状況' | '次の変化';

export interface Reason { topic: Topic; text: string }

export interface Explanation {
  /** The decision named the way players name it: 押し, ベタオリ, 牌効率, 打点重視, リーチ, ダマ… */
  stance: string;
  /** The decision and its main ground in one sentence. */
  headline: string;
  pick: OptionLine;
  others: OptionLine[];
  reasons: Reason[];
  /** The hand now and the table: round, turn, place. */
  now: string;
  context: string;
  /** How close the call is: Miai's own preference. */
  closeness: string;
  /** Each held tile's chance of dealing in now, to 下家, 対面 and 上家: Miai's own figures. */
  danger: { pai: string; seats: number[]; total: number }[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const comma = (x: number) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pts = (x: number) => comma(Math.round(x / 100) * 100);
const phase = (turn: number) => (turn <= 5 ? '序盤' : turn <= 11 ? '中盤' : '終盤');
const riskText = (x: number | null) => (x === null ? '—' : x < 0.01 ? '1%未満' : x < 0.1 ? `${(x * 100).toFixed(1)}%` : pct(x));
const say = (l: OptionLine) => (l.label.endsWith(' 切り') ? `打${l.label.slice(0, -3)}` : l.label);
const evText = (x: number) => comma(Math.round(x / 10) * 10);
const kinds = (ks: readonly number[]) => ks.map(kindText).join('・');
const blockText = (b: Block) => (b.kinds[0] >= 27 ? b.kinds.map(k => HONOUR_NAMES[k - 27]).join('') : b.kinds.map(k => (k % 9) + 1).join('') + '萬筒索'[Math.floor(b.kinds[0] / 9)]);
const strongWait = (l: Leave) => l.waitKinds.length >= 2 && l.ukeire >= 5;
const SEAT_NAMES = ['自分', '下家', '対面', '上家'];
const seatName = (seat: number, table: Table) => (table.players === 4 ? SEAT_NAMES[(seat - table.seat + 4) % 4] : `${seat + 1}番席`);

/** The draws of a 1-shanten part that lead to a strong wait. */
function goodDraws(l: Leave, visible: readonly number[]): number[] {
  if (l.shanten !== 1) return [];
  return l.ukeireKinds.filter(i => visible[i] < 4 && (goodShapeShare([...l.part], l.melds, [...visible], [{ i, left: 1 }]) ?? 0) > 0);
}

/** How many two-sided shapes a pair can grow into: none for honours and terminals, one for 2 and 8, two for 3 to 7. */
const pairChanges = (k: number) => (k >= 27 || k % 9 === 0 || k % 9 === 8 ? 0 : k % 9 === 1 || k % 9 === 7 ? 1 : 2);
const edgeDist = (k: number) => Math.min(k % 9, 8 - (k % 9));

/** What the discard was in the hand, for a regular hand: five blocks make a hand (four sets and a pair).
 *  `vs`: the runner-up's tile, to say why this one is the weaker of the two when the plain order of parts shows it. */
function structure(hand: number[], kind: number, melds: number, table: Table, vs = -1): { text: string; role: Block } | null {
  const blocks = blocksOf(hand, melds, kind);
  const holding = blocks.filter(b => b.kinds.includes(kind));
  const order = ['浮き牌', '辺張', '嵌張', '両面', '対子', '順子', '刻子'];
  const role = holding.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))[0];
  if (!role) return null;
  const real = blocks.filter(b => b.type !== '浮き牌');
  const n = real.length + melds;
  const list = real.map(blockText).join('・') + (melds ? `＋副露${melds}` : '');
  const K = kindText(kind);
  const floats = blocks.filter(b => b.type === '浮き牌').map(b => b.kinds[0]);
  const value = (k: number) => [31, 32, 33, table.roundWind, table.seatWind].includes(k);
  const alone = (k: number) => k >= 27 ? hand[k] === 1 : hand[k] === 1 && [-2, -1, 1, 2].every(d => { const p = (k % 9) + d; return p < 0 || p > 8 || hand[k + d] === 0; });
  if (role.type === '浮き牌') {
    const twin = real.find(b => b.kinds.includes(kind));
    if (n >= 5) return { role, text: `${list}で5ブロックは足りており、${K}は${twin ? `${blockText(twin)}に重なった余剰の1枚。` : 'どこにも属さない余剰牌。'}` };
    const reach = twoSided(kind);
    const worth = kind >= 27 ? (table.visible[kind] >= 3 ? '重なる見込みがほぼない字牌' : '重なる以外に使い道のない字牌')
      : reach.length === 2 ? '両面になる受けはあるが、残す浮き牌より優先度が低い牌'
      : reach.length === 1 ? `両面になるのが${kinds(reach)}引きだけの牌` : 'くっついても辺張・嵌張止まりの端牌';
    const keep = floats.filter(k => k !== kind && twoSided(k).length === 2);
    // Two lone tiles side by side: the plain order of floating tiles says which goes first.
    const rk = floatRank(kind, value(kind));
    const rv = vs >= 0 && vs !== kind && floats.includes(vs) && alone(vs) && alone(kind) ? floatRank(vs, value(vs)) : -1;
    const versus = rv > rk ? `浮き牌は客風牌＜一九牌＜役牌＜二八牌＜三七牌＜四〜六の順に強く、${K}（${FLOAT_NAMES[rk]}）は${kindText(vs)}（${FLOAT_NAMES[rv]}）より下。` : '';
    return { role, text: `まだ${n}ブロック（${list || 'なし'}）で${5 - n}つ不足。${K}は${worth}で、${keep.length ? `くっつきの種には${kinds([...new Set(keep)])}を残す。` : '残す価値が最も低い。'}${versus}` };
  }
  if (isSet(role)) return { role, text: `完成している面子（${blockText(role)}）から${K}を抜く。` };
  const pairBlocks = real.filter(b => b.type === '対子');
  if (role.type === '対子') {
    const pairs = pairBlocks.length;
    let why = '';
    if (n > 5 && pairs >= 3) {
      const pc = pairChanges(kind);
      const weakest = pairBlocks.every(b => pairChanges(b.kinds[0]) >= pc) && pairBlocks.some(b => pairChanges(b.kinds[0]) > pc);
      why = `3組目以降の対子は、落としても失う受けが1種2枚だけ。${weakest ? `中でも${K}の対子は両面への変化が${pc === 0 ? 'なく' : '1通りしかなく'}、最も弱い。` : ''}`;
    }
    return { role, text: (n > 5 ? `${list}の${n}ブロックで1つ過剰。対子${pairs}組のうち${K}を1枚外して5ブロックに絞る。` : pairs >= 2 ? `対子が${pairs}組あるので、雀頭を1組に決めて${K}を1枚外す。` : `唯一の雀頭候補${blockText(role)}に手をかける。`) + why };
  }
  const rr = shapeRank(role);
  const name = shapeName(role);
  let why = '';
  if (n > 5) {
    const rest = real.filter(b => isShape(b) && b !== role);
    if (rest.length && rest.every(b => shapeRank(b) >= rr)) {
      const tie = rest.find(b => Math.floor(shapeRank(b)) === Math.floor(rr));
      why = !tie ? `ターツの強さは辺張＜外側の嵌張＜内側の嵌張＜両面で、${name}${blockText(role)}が残る中で最も弱い。`
        : shapeRank(tie) > rr ? `同じ${name}の${blockText(tie)}と比べると、赤5を使いにくい分${blockText(role)}が下。` : '';
    }
    if (rr < 3 && pairBlocks.length === 2) {
      const changes = pairBlocks.reduce((a, b) => a + pairChanges(b.kinds[0]), 0);
      why += `対子2組は受けが2種4枚で愚形ターツと同じうえ、${changes ? `両面への変化が${changes}通りある` : 'ポンも利く'}ので2組とも残す。`;
    }
  }
  const other = role.kinds[0] === kind ? role.kinds[1] : role.kinds[0];
  const outer = rr < 3 && edgeDist(kind) < edgeDist(other) ? `端寄りの${K}から外し、残る${kindText(other)}にくっつく余地を残す。` : '';
  return { role, text: (n > 5 ? `${list}の${n}ブロックで1つ過剰。${name}${blockText(role)}を払って5ブロックに絞る。` : `${name}${blockText(role)}を払う。`) + why + outer };
}

/** How many kinds of improving draw make it worth waiting on a tenpai rather than declaring: about 9 early, 11 in mid-game,
 *  none late (null), by the theory book's tables for a better-wait change. */
const changesNeeded = (turn: number): number | null => (turn <= 4 ? 9 : turn <= 12 ? 11 : null);

/** The viewer's place if its points were `mine` and everyone else's stayed put; ties go to the seat nearer the dealer. */
function placeWith(table: Table, mine: number): number {
  const { scores, seat, oya, players } = table;
  const order = (s: number) => (s - oya + players) % players;
  return 1 + scores!.filter((v, s) => s !== seat && (v > mine || (v === mine && order(s) < order(seat)))).length;
}

/** The nearest seats above and below the viewer, and the point gaps to them. */
function neighbours(table: Table): { above: { s: number; diff: number } | null; below: { s: number; diff: number } | null } {
  const { scores, seat, place, oya, players } = table;
  if (!scores || place === null) return { above: null, below: null };
  const order = (s: number) => (s - oya + players) % players;
  const others = scores.map((v, s) => ({ v, s })).filter(x => x.s !== seat);
  const ahead = (x: { v: number; s: number }) => x.v > scores[seat] || (x.v === scores[seat] && order(x.s) < order(seat));
  const above = others.filter(ahead).sort((a, b) => a.v - b.v)[0];
  const below = others.filter(x => !ahead(x)).sort((a, b) => b.v - a.v)[0];
  return {
    above: above ? { s: above.s, diff: above.v - scores[seat] } : null,
    below: below ? { s: below.s, diff: scores[seat] - below.v } : null,
  };
}

/** The smallest hand, in 100s and at least 1,000, that is worth more than `x`. */
const beyond = (x: number) => Math.max(1000, Math.ceil((x + 1) / 100) * 100);

/** All-last: placement is all that counts, so read the hand as its four endings and what each does to the viewer's place. */
function allLastReasons(table: Table, pick: OptionLine, stance: string, facing: boolean): string[] {
  const { scores, place, players } = table;
  if (!scores || place === null) return [];
  const { above, below } = neighbours(table);
  const sticks = table.kyotaku * 1000, honba = table.honba * 300;
  const e = pick.ends;
  const ownWin = e ? e.riichiWin + e.damaWin + e.openWin : 0;
  const ending = !e ? '' : stance === 'ベタオリ'
    ? `降りた後の結末は、他家の和了${pct(e.tsumoLoss + e.sideRon)}・流局${pct(e.draw)}・放銃${pct(e.dealIn)}の見込み。`
    : `この選択の後の結末は、自分の和了${pct(ownWin)}・他家の和了${pct(e.tsumoLoss + e.sideRon)}・流局${pct(e.draw)}・放銃${pct(e.dealIn)}の見込み。`;
  const gapText = (s: number, diff: number, rank: number) => diff === 0
    ? `${seatName(s, table)}と同点（席順で${rank < place ? '相手が上' : '自分が上'}）` : `${rank}着の${seatName(s, table)}と${comma(diff)}点差`;
  const parts: string[] = [];
  if (!above) {
    parts.push(`トップ目${below ? `で、${gapText(below.s, below.diff, 2)}` : ''}。和了れば打点に関係なく1着を守れる。`);
  } else {
    const side = beyond(above.diff - sticks - honba);
    const direct = beyond((above.diff - sticks) / 2 - honba);
    parts.push(`${gapText(above.s, above.diff, place - 1)}。${side <= 1000 ? 'どんな和了でも着順が上がる。' : `和了れば、脇からの出和了なら${comma(side)}点以上${direct < side ? `（直撃なら${comma(direct)}点以上）` : ''}で着順が上がる。`}`);
  }
  if (below) {
    const name = seatName(below.s, table);
    const theirs = beyond(below.diff - sticks - honba);
    const side = beyond(below.diff - honba);
    const direct = beyond((below.diff - sticks) / 2 - honba);
    parts.push(theirs <= 1000 ? `逆に${name}に和了られると、点数に関係なく抜かれる。` : `逆に${name}は${comma(theirs)}点以上の出和了で自分を抜く。`);
    parts.push(side <= 1000 ? `放銃すれば、どんな手でも${place + 1}着に落ちる。` : `放銃は、他家へなら${comma(side)}点以上、${name}への直撃なら${comma(direct)}点以上で${place + 1}着に落ちる。`);
    if (below.diff < 4000 && theirs > 1000) parts.push('流局でも、ノーテン罰符で入れ替わりうる点差。');
  } else if (place === players && (!facing || stance === '押し')) {
    parts.push('ラス目なので、放銃しても着順はこれ以上下がらない。');
  }
  return [`オーラスは着順だけで考える局面。${ending}`, parts.join('')];
}

/** The hand before all-last: the gaps that the last hand will be played on. */
function lastTwoText(table: Table): string | null {
  if (!table.scores || table.place === null) return null;
  const { above, below } = neighbours(table);
  const place = table.place;
  const gaps = [above ? `${place - 1}着の${seatName(above.s, table)}と${comma(above.diff)}点差` : '', below ? `${place + 1}着の${seatName(below.s, table)}と${comma(below.diff)}点差` : ''].filter(Boolean).join('、');
  return `ラス前で${gaps}。残り2局なので、この局の収支より、オーラスを迎える時の着順を重く見る局面。`;
}

export function explain(result: StepAnalysisResult, events: readonly MjaiEvent[], seat: number, hand: string[], bot = '', east = false): Explanation | null {
  memo = new Map();
  const at = fromMiai(result, bot);
  if (at === null) return null;
  const { decision, tiles } = at;
  const table = readTable(events, seat, hand);
  // An east-only game ends with East 4.
  if (east && !table.allLast) { const w = events.find(e => e.type === 'start_kyoku'); if (w?.bakaze === 'E') { table.allLast = w.kyoku === 4; table.lastTwo = w.kyoku === 3; } }
  const options = distinct([...decision.options].sort((a, b) => b.p - a.p));
  const pickOption = options[0];
  const lines = options.slice(0, 6).map(o => lineOf(o, pickOption, decision, tiles, table));
  const pick = lines[0];
  const others = lines.slice(1, 4);
  const second = others[0];

  const c = counts(hand);
  const handNow = hand.length % 3 === 1 ? ukeire(c, table.melds, table.visible) : null;
  const sNow = handNow?.s ?? shanten(c, table.melds);
  const now = handNow !== null ? `今の手：${shantenText(handNow.s)}（受け入れ${handNow.total}枚）` : `今の手：${shantenText(sNow)}`;
  const context = [
    table.round, table.dealer ? '親' : '子', `${table.turn + (hand.length % 3 === 2 ? 1 : 0)}巡目（${phase(table.turn)}）`,
    table.place !== null && table.points !== null ? `${table.place}位 ${pts(table.points)}点` : '',
    table.riichi.length > 0 ? `リーチ者${table.riichi.length}人${table.riichi.some(r => r.dealer) ? '（親リーチ含む）' : ''}` : '',
  ].filter(Boolean).join(' / ');

  const reasons: Reason[] = [];
  const add = (topic: Topic, text: string) => { if (text) reasons.push({ topic, text }); };
  const gap = second === undefined ? 1 : pick.p - second.p;
  const closeness = second === undefined ? 'ほぼ一択'
    : pick.p >= 0.85 ? `ほぼ一択（選択率 ${pct(pick.p)}）`
    : gap >= 0.3 ? `明確に優勢（${pct(pick.p)} 対 ${pct(second.p)}）`
    : `僅差（${pct(pick.p)} 対「${second.label}」${pct(second.p)}）`;

  const yakuhaiKinds = [31, 32, 33, table.roundWind, table.seatWind];
  const planNames = (ps: Plan[]) => ps.map(x => x.name).join('・');
  const pl = pick.leave;
  const type = pick.type;
  let stance = '';
  let headline = '';

  /** The trade between two choices in Miai's own figures: win chance, value and what the hand is worth on average. */
  const trade = (r: OptionLine | undefined, name = r ? say(r) : ''): string => {
    if (!r || pick.win === null || r.win === null || pick.winPoints === null || r.winPoints === null || (pick.win < 0.03 && r.win < 0.03)) return '';
    const dw = Math.round(pick.win * 100) - Math.round(r.win * 100);
    const dv = Math.round((pick.winPoints - r.winPoints) / 100) * 100;
    const ev = pick.win * pick.winPoints, er = r.win * r.winPoints;
    const moreWins = dw >= 1, lessWins = dw <= -1;
    const more = dv >= 200, less = dv <= -200;
    const wins = `和了率は${pct(r.win)}→${pct(pick.win)}`, vals = `平均打点は${pts(r.winPoints)}→${pts(pick.winPoints)}点`;
    const flat = Math.abs(ev - er) < Math.max(40, er * 0.04);
    const total = `掛け合わせた期待打点は${evText(er)}→${evText(ev)}点`;
    if (!moreWins && !lessWins && !more && !less) return `${name}と比べて和了率（${pct(pick.win)}）も平均打点（約${pts(pick.winPoints)}点）もほぼ同じ。`;
    if (!lessWins && !less) return `${name}と比べて${[moreWins ? wins : '', more ? vals : ''].filter(Boolean).join('、')}。${moreWins && more ? '速度と打点の両方で上回る。' : moreWins ? '打点を落とさず速度で上回る。' : '速度を落とさず打点で上回る。'}`;
    if (lessWins && more) return `${name}と比べて${wins}に落ちるが、${vals}に上がる。${total}${flat ? 'でほぼ釣り合う。' : ev > er ? 'で、打点を取る方が得。' : 'で、攻撃面だけなら損。'}`;
    if (moreWins && less) return `${name}と比べて${vals}に落ちるが、${wins}に上がる。${total}${flat ? 'でほぼ釣り合う。' : ev > er ? 'で、速度を取る方が得。' : 'で、攻撃面だけなら損。'}`;
    return `${name}と比べて${[lessWins ? wins : '', less ? vals : ''].filter(Boolean).join('、')}。攻撃面では譲っている。`;
  };
  /** The deal-in and draw side of the same comparison, only where it differs. */
  const guard = (r: OptionLine | undefined): string => {
    if (!r?.ends || !pick.ends) return '';
    const d = Math.round(pick.ends.dealIn * 100) - Math.round(r.ends.dealIn * 100);
    const theirs = (e: Ends) => e.tsumoLoss + e.sideRon + e.dealIn;
    const t = Math.round(theirs(pick.ends) * 100) - Math.round(theirs(r.ends) * 100);
    const parts = [
      Math.abs(d) >= 2 ? `局を通した放銃率は${pct(r.ends.dealIn)}→${pct(pick.ends.dealIn)}に${d < 0 ? '下がる' : '上がる'}。` : '',
      t <= -4 ? `先に和了って相手の和了を潰せる分、他家に和了られる割合も${pct(theirs(r.ends))}→${pct(theirs(pick.ends))}に減る。` : '',
    ];
    return parts.join('');
  };
  const waitLine = (l: Leave) => `${kinds(l.waitKinds)}の${waitShape(l.part, l.melds, l.waitKinds)}・残り${l.ukeire}枚`;
  const furiten = (l: Leave) => l.waitKinds.some(k => table.ownRiver.has(k));
  /** Push against fold on win and deal-in alone: the win-to-deal-in ratio the points ask for, and the one Miai sees. */
  const breakEven = (l: OptionLine): { need: number; have: number } | null => {
    const e = l.ends;
    const loss = l.dealInPoints ?? l.lossPoints;
    if (!e || l.win === null || l.winPoints === null || loss === null || l.win < 0.02 || e.dealIn < 0.01) return null;
    return { need: loss / l.winPoints, have: l.win / e.dealIn };
  };
  const times = (x: number) => `${x >= 10 ? Math.round(x) : x.toFixed(1)}倍`;
  // Rough han by value: an open hand of 3 han is about 3,900 (5,800 as dealer); 1 han is under about 1,500 (1,800).
  const threeHan = table.dealer ? 5800 : 3900;
  const oneHan = table.dealer ? 1800 : 1450;
  /** All-last: whether putting out a riichi stick would drop the viewer below the next seat. */
  const stickDrop = (): string | null => {
    if (!table.allLast || !table.scores || table.place === null || table.points === null) return null;
    const { below } = neighbours(table);
    if (!below || placeWith(table, table.points - 1000) <= table.place) return null;
    return seatName(below.s, table);
  };

  /** A tile's safety against the riichi, and who it is really dangerous to when that is someone else. */
  const dangerOf = (l: OptionLine): string => {
    const read0 = [...new Set(l.discard!.safety)].join('と');
    const k = l.discard!.kind;
    // Against two riichi, only what holds against both.
    const each = table.riichi.map((r, i) => safetyNotes(k, l.discard!.safety[i], r, table.dora, table.visible, c[k]));
    const notes = (each[0] ?? []).filter(n => each.every(x => x.includes(n)));
    const read = notes.length ? `${read0}（${notes.join('・')}）` : read0;
    if (l.dealIn === null || (read0 === '現物' && l.dealIn < 0.01)) return read;
    const t = tiles.find(x => indexOf(x.pai) === l.discard!.kind);
    const by = t ? t.seats.map((v, i) => ({ who: (seat + i + 1) % table.players, v: v.reduce((a, b) => a + b, 0) })).sort((a, b) => b.v - a.v)[0].who : -1;
    return by >= 0 && l.dealIn >= 0.01 && !table.riichi.some(r => r.seat === by)
      ? (['無スジ', '片スジ'].includes(read0) ? `リーチに${read}で、${seatName(by, table)}にも危なく放銃率${riskText(l.dealIn)}` : `リーチには${read}だが、${seatName(by, table)}に危なく放銃率${riskText(l.dealIn)}`)
      : `${read}で放銃率${riskText(l.dealIn)}`;
  };
  const discards = lines.filter(l => l.leave !== null && l.discard !== null);
  const minShanten = discards.length > 0 ? Math.min(...discards.map(l => l.leave!.shanten)) : null;
  const maxUkeire = minShanten === null ? null : Math.max(...discards.filter(l => l.leave!.shanten === minShanten).map(l => l.leave!.ukeire));
  const efficient = discards.find(l => l.leave!.shanten === minShanten && l.leave!.ukeire === maxUkeire) ?? null;
  const facing = table.riichi.length > 0;

  if (type === 'hora') {
    stance = '和了';
    headline = '和了。見逃して高めや順位を狙う価値はないという判断です。';
  } else if (type === 'ryukyoku') {
    stance = '流局';
    headline = '九種九牌で流す。国士や染め手に向かう価値より、配牌をやり直す価値が上という判断です。';
  } else if (type === 'reach' && pl !== null) {
    stance = facing ? '追っかけリーチ' : '先制リーチ';
    const good = strongWait(pl);
    headline = `${waitLine(pl)}で${facing ? '追っかけリーチ' : 'リーチ'}。${good ? '良形なので曲げない理由がありません。' : facing ? '愚形でも、降りるより勝負した方が得という判断です。' : '愚形でも、先手を取って相手の手を止める価値が上回ります。'}`;
    if (furiten(pl)) add('押し引き', 'フリテンなのでロン和了はできず、ツモ専の待ち。それでもリーチを選んでいます。');
    const dama = lines.find(l => l.type === 'dahai' && l.leave?.shanten === 0);
    if (dama) add('期待値', trade(dama, 'ダマ'));
    if (dama?.winPoints && pick.winPoints && dama.winPoints <= threeHan && pick.winPoints >= dama.winPoints * 1.3)
      add('打点', `ダマの平均約${pts(dama.winPoints)}点に対し、リーチなら約${pts(pick.winPoints)}点。安い手ほど、リーチ・ツモ・裏ドラの上積みで打点が大きく伸びる。`);
    const dropTo = stickDrop();
    if (dropTo) {
      const gain = dama?.win != null && pick.win !== null && dama.winPoints !== null && pick.winPoints !== null
        ? [pick.win - dama.win >= 0.01 ? '和了率' : '', pick.winPoints - dama.winPoints >= 200 ? '打点' : ''].filter(Boolean).join('と') : '';
      add('点棒状況', `リーチ棒1,000点を出すと${dropTo}を下回り、和了れずに終われば着順が一つ落ちる。${gain ? `それでも曲げて${gain}を取る判断。` : 'それでも曲げる方が上という判断。'}`);
    }
    if (facing) {
      const w = pl.waitKinds.filter(k => table.riichi.some(r => r.safe.has(k)));
      if (w.length) add('押し引き', `${kinds(w)}はリーチ者の現物。降りる他家から出やすく、脇からの出和了が期待できます。`);
      if (pick.dealIn !== null) add('守備', `宣言牌の放銃率は${riskText(pick.dealIn)}${pick.dealInPoints ? `、当たれば平均約${pts(pick.dealInPoints)}点` : ''}。`);
    }
    const imp = improvements(pl.part, pl.melds, table.visible);
    if (!good && imp.length) {
      const need = changesNeeded(table.turn);
      add('次の変化', `ダマなら${kinds(imp.slice(0, 4).map(x => x.kind))}${imp.length > 4 ? 'など' : ''}引きで待ちが広がりますが、そうした変化は${imp.length}種。${need === null ? '終盤は手変わりを待つ巡目が残っていないので、今曲げます。' : imp.length < need ? `テンパイ後に手変わりを待つなら${phase(table.turn)}で${need}種前後は欲しく、届かないので今曲げます。` : '手変わりを待つより今曲げる方を取っています。'}`);
    }
  } else if (type === 'dahai' && pl !== null && pl.shanten === 0 && lines.some(l => l.type === 'reach')) {
    stance = 'ダマテン';
    const r = lines.find(l => l.type === 'reach')!;
    headline = `${waitLine(pl)}のテンパイだが、曲げずにダマ。`;
    add('期待値', trade(r, 'リーチ'));
    add('守備', guard(r) && `${guard(r)}ダマなら危険牌を引いた時に降りられます。`);
    if (pick.winPoints && r.winPoints && pick.winPoints >= (table.dealer ? 11000 : 7500) && r.winPoints < pick.winPoints * 1.35)
      add('打点', `ダマでも平均約${pts(pick.winPoints)}点ある手。もともと高い手はリーチで増える割合が小さく、出和了のしやすさが勝る。`);
    else if (pl.ukeire <= 2) add('押し引き', `待ちは残り${pl.ukeire}枚と薄い。曲げても和了りにくいので、手変わりと降りの余地を残す。`);
    const dropTo = stickDrop();
    if (dropTo) add('点棒状況', `曲げるとリーチ棒1,000点で${dropTo}を下回り、和了れずに終われば着順が一つ落ちる。ダマならその心配がない。`);
    else if (table.allLast && table.place === 1) add('点棒状況', '和了ればトップのまま。打点の上積みより、出和了のしやすさと降りの余地を取るダマ。');
    const later = pick.ends && pick.win ? pick.ends.riichiWin / pick.win : 0;
    const imp = improvements(pl.part, pl.melds, table.visible);
    const need = changesNeeded(table.turn);
    const enough = need !== null && imp.length >= need ? `待ちが広がる変化は${imp.length}種あり、テンパイ後に手変わりを待つ目安（${phase(table.turn)}で${need}種前後）に届く。` : '';
    if (later >= 0.25) add('次の変化', `この選択からの和了の${pct(later)}は、後でリーチをかけてからのもの。${imp.length ? `${kinds(imp.slice(0, 4).map(x => x.kind))}${imp.length > 4 ? 'など' : ''}引きの手変わり（待ち最大${imp[0].total}枚）を待ってから曲げる含みのダマ。` : '手変わりを待ってから曲げる含みのダマ。'}${enough}`);
    else if (imp.length) add('次の変化', `${kinds(imp.slice(0, 4).map(x => x.kind))}${imp.length > 4 ? 'など' : ''}を引けば待ちが最大${imp[0].total}枚に広がる手変わりあり。そこで曲げる選択肢を残せます。${enough}`);
  } else if (type === 'none') {
    const ron = lines.find(l => l.type === 'hora');
    const call = lines.find(l => l.type === 'chi' || l.type === 'pon' || l.type === 'daiminkan');
    stance = ron ? '見逃し' : 'スルー';
    headline = ron ? '和了を見逃す。着順か打点の条件を優先した判断です。' : call ? `${call.label}はせず門前を維持。` : '鳴かずに進める。';
    if (call?.leave && pl) {
      const same = call.leave.shanten >= pl.shanten;
      const cheaper = call.winPoints !== null && pick.winPoints !== null && pick.winPoints > call.winPoints;
      const callEvent = options[lines.indexOf(call)]?.event;
      const ponValue = callEvent?.type === 'pon' && yakuhaiKinds.includes(indexOf(callEvent.pai ?? ''));
      const early = !same && call.leave.shanten === 0 && pl.shanten === 1 && table.turn < 8 && cheaper
        ? 'まだ8巡目より前なので門前の1向聴を保つ（8巡目あたりからは鳴いてテンパイを取る方に傾く）。' : '';
      const pairs7 = table.melds === 0 && sevenPairsShanten(c) <= 1 && sevenPairsShanten(c) <= regularShanten([...c], 0);
      const keepValue = !ponValue || !cheaper ? '' : pairs7 ? '七対子1向聴の手は、役牌でも鳴かずに七対子を見ることがある。'
        : table.turn <= 6 && pl.shanten <= 1 ? '序盤から1向聴の手は門前でも早いテンパイが見込めるので、役牌でも鳴かずに打点を残す。' : '';
      add('鳴き', (same ? `鳴いても${shantenText(pl.shanten)}のまま進まず、門前の権利だけを失います。`
        : `鳴けば${shantenText(pl.shanten)}→${shantenText(call.leave.shanten)}（受け入れ${call.leave.ukeire}枚）と一歩進みますが、リーチ・一発・裏ドラと守備力を手放します。`) + (keepValue || early));
    }
    if (call?.winPoints && pick.winPoints && call.winPoints < oneHan && pick.winPoints > call.winPoints)
      add('鳴き', `鳴いた場合の平均は約${pts(call.winPoints)}点。安い仕掛けのために門前の権利を手放す価値は小さい。`);
    add('期待値', trade(call));
    add('守備', `${guard(call)}${facing && call ? 'リーチを受けており、鳴くと切れる安全牌の数も減ります。' : ''}`);
  } else if ((type === 'chi' || type === 'pon') && pl !== null) {
    stance = '鳴き';
    const skip = lines.find(l => l.type === 'none');
    const consumed = pickOption.event.consumed ?? [];
    const cc = [...c];
    for (const t of consumed) { const i = indexOf(t); if (i >= 0) cc[i]--; }
    const called = pickOption.event.pai ? indexOf(pickOption.event.pai) : -1;
    const after = plansOf(cc, [...table.meldSets, { type, kinds: [...consumed.map(indexOf), called].filter(i => i >= 0) }], yakuhaiKinds, table.visible);
    headline = `${pick.label}で${shantenText(pl.shanten)}（受け入れ${pl.ukeire}枚）${skip?.leave && skip.leave.shanten > pl.shanten ? 'へ一歩進める' : ''}。`;
    const firstValue = type === 'pon' && table.melds === 0 && yakuhaiKinds.includes(called) ? '役牌の1鳴きで役が確定し、以後はどこからでも鳴いて手を進められる。' : '';
    add('狙い', after.length ? `鳴いた後の役は${planNames(after)}。${firstValue}` : '鳴いた後の役がまだ確定しない仕掛け。役牌の重なりや、手なりのタンヤオ・染め手への移行が前提です。');
    if (pl.shanten === 0 && skip?.leave?.shanten === 1 && table.turn >= 8 && pick.winPoints !== null && pick.winPoints >= oneHan)
      add('鳴き', table.turn >= 14 ? '流局が近く、門前の1向聴より今テンパイを取る価値が大きい（テンパイ料も含めて）。' : '8巡目を過ぎると、門前の1向聴を保つより鳴いてテンパイを取る方が良くなりやすい。');
    if (skip?.leave && skip.leave.shanten <= pl.shanten) add('鳴き', '向聴数は進みませんが、急所や役を先に確保する鳴きです。');
    const worthIt = !skip || skip.win === null || skip.winPoints === null || (pick.win ?? 0) * pick.winPoints! >= skip.win * skip.winPoints * 0.96;
    if (pick.winPoints && pick.winPoints >= threeHan && worthIt)
      add('鳴き', `鳴いても平均約${pts(pick.winPoints)}点${pick.mangan !== null && pick.mangan >= 0.3 ? `（満貫以上${pct(pick.mangan)}）` : ''}。3翻級の打点が残る仕掛けは、門前にこだわるより速度を取る方が得になりやすい。`);
    else if (pick.winPoints && pick.winPoints < oneHan) {
      const why = pl.shanten === 0 ? 'それでもテンパイが取れる鳴きは、先に和了の権利を持つ価値が大きい。'
        : table.turn >= 12 ? '安い仕掛けでも、終盤は和了やテンパイを取る価値が上がる。'
        : skip?.win != null && pick.win !== null && pick.win - skip.win >= 0.03 ? `安い仕掛けは損になりやすいが、和了率が${pct(skip.win)}→${pct(pick.win)}に上がる分を取っている。` : '';
      if (why) add('鳴き', `鳴いた後は平均約${pts(pick.winPoints)}点の安手。${why}`);
    }
    add('期待値', trade(skip, 'スルー'));
    add('守備', guard(skip));
  } else if (type === 'ankan' || type === 'kakan' || type === 'daiminkan') {
    stance = 'カン';
    headline = `${pick.label}。嶺上牌での1ツモと新ドラで、手の価値を上げにいきます。`;
    // The kan helps whoever is nearest a win: say so when that is plainly the viewer.
    const kk = indexOf(type === 'ankan' ? pickOption.event.consumed?.[0] ?? '' : pickOption.event.pai ?? '');
    const ck = [...c];
    if (kk >= 0) ck[kk] -= type === 'ankan' ? 4 : type === 'kakan' ? 1 : 3;
    const ready = kk >= 0 && ck[kk] >= 0 && shanten(ck, table.melds + (type === 'kakan' ? 0 : 1)) === 0;
    if (facing && ready) add('押し引き', 'リーチを受けていても自分もテンパイ。カンの恩恵（新ドラ・嶺上の1ツモ）は和了に近い者ほど大きい。');
    else if (!facing && table.callers.length === 0) add('押し引き', 'カンの恩恵は和了に一番近い者が受ける。他家にリーチも2副露以上の仕掛けもない今は、カンで他家を助けてしまうリスクが比較的小さい。');
    add('期待値', trade(second));
    add('守備', guard(second));
  } else if (pl !== null && pick.discard !== null) {
    const d = pick.discard;
    const K = kindText(d.kind);
    // The choice to set this one against: the widest one if Miai left it, else the runner-up.
    const keepsPace = minShanten !== null && pl.shanten === minShanten;
    const nearWidest = keepsPace && maxUkeire !== null && maxUkeire - pl.ukeire <= 2;
    const runnerUp = discards.find(l => l !== pick);
    const rival = efficient !== null && efficient !== pick && !(nearWidest && runnerUp && runnerUp !== efficient) ? efficient : runnerUp;
    const sevenPairs = table.melds === 0 && sevenPairsShanten(c) < regularShanten([...c], 0);
    const orphans = table.melds === 0 && thirteenOrphansShanten(c) < Math.min(sevenPairsShanten(c), regularShanten([...c], 0));
    const built = sevenPairs || orphans ? null : structure(c, d.kind, table.melds, table, rival?.discard?.kind ?? -1);

    if (facing) {
      const dealIns = discards.map(l => l.dealIn).filter((x): x is number => x !== null);
      const safest = dealIns.length ? Math.min(...dealIns) : null;
      const extra = pick.dealIn !== null && safest !== null ? pick.dealIn - safest : 0;
      // Tiles in hand safe against every riichi, once this one is gone.
      const left = hand.map(indexOf).filter(k => table.riichi.every(r => r.safe.has(k))).length - (table.riichi.every(r => r.safe.has(d.kind)) ? 1 : 0);
      const danger = `${K}は${dangerOf(pick)}`;
      if (!keepsPace && extra < 0.01) {
        stance = 'ベタオリ';
        headline = `${danger}。${shantenText(minShanten)}の手では押す見返りが足りず、降ります。`;
      } else if (keepsPace && extra >= 0.03) {
        stance = '押し';
        headline = pl.shanten === 0 ? `${danger}。それでも${waitLine(pl)}のテンパイなので押します。` : `${danger}。それでも${shantenText(pl.shanten)}・受け入れ${pl.ukeire}枚を保って押します。`;
      } else if (keepsPace && pick.win !== null && discards.some(l => l !== pick && (l.win ?? 0) - pick.win! >= 0.04 && (l.dealIn ?? 0) - (pick.dealIn ?? 0) >= 0.015)) {
        stance = '守備優先';
        headline = `${danger}。和了を追う牌もあるが、放銃を避ける方を取ります。`;
      } else if (keepsPace) {
        stance = '無理なく前進';
        headline = `${danger}。危険をほとんど増やさずに${pl.shanten === 0 ? 'テンパイ' : shantenText(pl.shanten)}を維持できます。`;
      } else {
        stance = '回し打ち';
        headline = `${danger}。一度${shantenText(pl.shanten)}に下げ、危険牌を止めながら復活を見ます。`;
      }
      const push = discards.filter(l => l !== pick && l.leave!.shanten <= pl.shanten && l.dealIn !== null && pick.dealIn !== null && l.dealIn - pick.dealIn >= 0.015).sort((a, b) => a.leave!.shanten - b.leave!.shanten || b.p - a.p)[0];
      if (push) {
        const gain = push.win !== null && pick.win !== null ? push.win - pick.win : 0;
        const cost = `${dangerOf(push)}${push.dealInPoints ? `、当たれば平均約${pts(push.dealInPoints)}点` : ''}`;
        const be = breakEven(push);
        const ratio = be && be.have < be.need * 0.85 ? `局全体では和了${pct(push.win!)}・放銃${pct(push.ends!.dealIn)}。和了と放銃だけで比べても、和了率が放銃率の${times(be.need)}要るところ${times(be.have)}しかない。` : '';
        const pl2 = push.leave!;
        const rate = pl2.shanten === 1 ? `（受け入れ${pl2.ukeire}枚、1巡あたりのテンパイ率は約${Math.round(pl2.ukeire * 5 / 6)}%）` : '';
        const weak = pl2.shanten === 0 && !strongWait(pl2) && push.winPoints !== null && push.winPoints < (table.dealer ? 7700 : 5200) ? '愚形で打点も高くないテンパイは、リーチに押す見返りが小さい。' : '';
        add('押し引き', gain >= 0.01 ? `${say(push)}なら${shantenText(push.leave!.shanten)}${rate}で和了率は${pct(pick.win!)}→${pct(push.win!)}に上がるが、${cost}。${ratio || '釣り合わないという判断。'}` : `${say(push)}は${cost}。しかも和了率は上がらず、切る理由がない。`);
        if (weak && gain >= 0.01) reasons[reasons.length - 1].text += weak;
      } else if (stance === '押し') {
        const calm = [...discards].sort((a, b) => a.dealIn! - b.dealIn!)[0];
        const be = breakEven(pick);
        if (be && be.have >= be.need * 1.15) add('押し引き', `押した後の見込みは局全体で和了${pct(pick.win!)}・放銃${pct(pick.ends!.dealIn)}。和了れば平均約${pts(pick.winPoints!)}点、当たれば約${pts((pick.dealInPoints ?? pick.lossPoints)!)}点なので、和了率が放銃率の${times(be.need)}あれば釣り合う。実際は${times(be.have)}あり、押しが見合う。`);
        else if (calm !== pick && calm.win !== null && pick.win !== null && pick.win - calm.win >= 0.01) add('押し引き', `最も安全な${say(calm)}（放銃率${riskText(calm.dealIn)}）なら和了率は${pct(calm.win)}。押せば${pct(pick.win)}${pick.winPoints ? `・平均約${pts(pick.winPoints)}点` : ''}で、その差を取る判断。`);
      }
      // The rules of thumb behind a push: a good wait pushes, a bad one needs points; a 1-shanten needs width.
      if (stance === '押し' && !table.allLast) {
        const big = pick.winPoints !== null && pick.winPoints >= (table.dealer ? 7700 : 5200);
        const r = pl.ukeire * 5 / 6;
        const note = pl.shanten === 0 ? (strongWait(pl) ? '良形テンパイは、リーチを受けても押すのが基本。' : big ? '愚形テンパイの押しは打点次第で、この打点なら押せる側。' : '')
          : pl.shanten === 1 ? `切った後の1向聴は受け入れ${pl.ukeire}枚で、1巡あたりのテンパイ率にして約${Math.round(r)}%（枚数×5/6が目安）。${r >= 20 ? 'これだけ広ければ、テンパイしているつもりで押し引きを決めてよい。' : r < 12 && pick.winPoints !== null && pick.winPoints >= (table.dealer ? 18000 : 12000) ? `狭い1向聴だが、平均約${pts(pick.winPoints)}点の大物手なので押す。` : ''}` : '';
        const own = reasons.find(x => x.topic === '押し引き');
        if (note && own) own.text += note; else add('押し引き', note);
      }
      if (stance === '守備優先') add('押し引き', `押し切るのでもベタオリでもない中間の選択。危険を抑えた${K}で${shantenText(pl.shanten)}を保ち、和了の目を残す。`);
      else if (stance === '回し打ち' && (pick.win ?? 0) >= 0.02) add('押し引き', `ベタオリとの違いは、安全寄りの牌を切りながら形を残すこと。テンパイし直せば和了の目がある（和了率${pct(pick.win!)}）。`);
      // Folding through needs about three safe tiles until mid-game and two late.
      const enough = left >= (table.turn <= 11 ? 3 : 2);
      const outlook = stance === 'ベタオリ' && enough ? '降り切る目安（中盤まで3枚・終盤2枚）に届いている。'
        : stance === '押し' && left === 1 && table.turn <= 11 ? '中盤で安全牌1枚では降り切れないことが多く、押す後押しになる。' : '';
      add('守備', `${left > 0 ? `切った後も共通の安全牌が${left}枚残る。` : '切った後に共通の安全牌は残らず、次巡から選択が苦しくなる。'}${outlook}${table.riichi.some(r => r.dealer) ? '相手は親なので失点は1.5倍。' : ''}`);
    } else if (rival && !nearWidest && rival.leave) {
      const e = rival.leave, ed = rival.discard!;
      const why: string[] = [];
      if (pl.dora > e.dora) why.push('ドラ');
      if (pl.tanyao && !e.tanyao) why.push('タンヤオ');
      if (pl.yakuhai > e.yakuhai) why.push('役牌');
      else if (yakuhaiKinds.includes(ed.kind) && c[ed.kind] === 1 && table.visible[ed.kind] <= 2) why.push(`${kindText(ed.kind)}の重なり`);
      const shape = pl.goodShape !== null && e.goodShape !== null && pl.goodShape - e.goodShape >= 0.08;
      const guards = (ed.kind >= 27 || rival.dealIn !== null) && pick.dealIn !== null && rival.ends && pick.ends && rival.ends.dealIn - pick.ends.dealIn >= 0.01;
      const clear = pick.win !== null && rival.win !== null && pick.winPoints !== null && rival.winPoints !== null && pick.winPoints - rival.winPoints >= 400;
      stance = why.length || clear ? '打点重視' : shape ? '好形重視' : guards ? '守備含み' : '総合判断';
      headline = pl.shanten > e.shanten
        ? `${shantenText(e.shanten)}から${shantenText(pl.shanten)}に戻してでも${K}を切る。${why.length ? `${why.join('・')}を残すためです。` : clear ? '打点を作り直すためです。' : guards ? '守備を優先した手順です。' : ''}`
        : `受け入れは${pl.ukeire}枚で、最大の${say(rival)}（${e.ukeire}枚）より狭い。${why.length ? `代わりに${why.join('・')}を残せます。` : clear ? '代わりに打点が上がります。' : shape ? '代わりに好形テンパイ率が上がります。' : guards ? '代わりに先の放銃を減らせます。' : 'ただし枚数の差ほど和了率は変わりません。'}`;
      if (built) add('構造', built.text);
      if (shape) add('牌理', `好形（2種・5枚以上）でテンパイする割合は${pct(e.goodShape!)}→${pct(pl.goodShape!)}。枚数より最終形を取っています。`);
    } else {
      stance = '牌効率';
      headline = pl.shanten === 0 ? `${K}を切って${waitLine(pl)}でテンパイ。`
        : `${K}を切って${shantenText(pl.shanten)}。受け入れは${pl.ukeireKinds.length}種${pl.ukeire}枚で${pl.ukeire === maxUkeire ? '候補の中で最大' : `最大（${maxUkeire}枚）とほぼ同じ`}です。`;
      if (sevenPairs) add('構造', `面子手より七対子が近い形。対子を崩さず、${K}は${table.visible[d.kind] >= 3 ? 'すでに場に見えていて重なりにくい単騎候補' : '重なりを待つ価値が一番低い単騎候補'}です。`);
      else if (orphans) add('構造', '国士無双が最も近い形。必要のない中張牌から切ります。');
      else if (built) add('構造', built.text);
      if (rival?.leave) {
        const lost = pl.ukeireKinds.filter(k => !rival.leave!.ukeireKinds.includes(k));
        if (rival.leave.shanten > pl.shanten) add('牌理', `${say(rival)}だと${shantenText(rival.leave.shanten)}に後退します。`);
        else if (rival.leave.ukeire < pl.ukeire && lost.length) add('牌理', `${say(rival)}だと${kinds(lost.slice(0, 6))}の受けを失い、${pl.ukeire}→${rival.leave.ukeire}枚に減ります。`);
        else if (rival.leave.ukeire === pl.ukeire) add('牌理', `${say(rival)}とは受け入れが同じ${pl.ukeire}枚。枚数では差がつかず、${rival.discard!.kind >= 27 && d.kind < 27 ? `${kindText(rival.discard!.kind)}の守備力` : pl.goodShape !== null && rival.leave.goodShape !== null && Math.abs(pl.goodShape - rival.leave.goodShape) >= 0.05 ? `好形テンパイ率（${pct(rival.leave.goodShape)}→${pct(pl.goodShape)}）` : d.kind >= 27 && rival.discard!.kind >= 27 ? '字牌の処理順' : '手変わりと打点'}の違いです。`);
      }
    }

    // Yaku: only what the discard changes, or the direction when there is one.
    const alive = stance !== 'ベタオリ' && (pick.win ?? 1) >= 0.05;
    if (alive) {
      const near = (ps: Plan[]) => ps.filter(x => x.name !== '七対子' || sevenPairsShanten(c) <= regularShanten([...c], 0));
      const before = near(plansOf(c, table.meldSets, yakuhaiKinds, table.visible));
      const c2 = [...c]; c2[d.kind]--;
      const after = near(plansOf(c2, table.meldSets, yakuhaiKinds, table.visible));
      const lost = before.filter(x => x.uses(d.kind) && !after.some(y => y.name === x.name));
      if (lost.length) add('狙い', `${planNames(lost)}は見切り、${after.length ? `${planNames(after)}に絞ります。` : '手なりの速度を優先します。'}`);
      else if (after.length && pl.shanten > 0) add('狙い', `見える役は${planNames(after)}。${K}はその形に関わらないか、切っても残ります。`);
      else if (after.length === 0 && table.melds > 0 && pl.shanten > 0) add('狙い', '副露しているのに役がまだ見えない手。役の確保が最優先の課題です。');
    }
    if (d.dora) {
      const awkward = !facing && ((d.kind >= 27 && !yakuhaiKinds.includes(d.kind)) || d.kind % 9 === 0 || d.kind % 9 === 8) ? '客風や一九のドラは面子に組み込みにくく、手が進むほど浮きやすい。' : '';
      const still = !facing && pick.winPoints !== null && pick.winPoints >= (table.dealer ? 7700 : 5200) ? '切っても打点は十分に残る手。' : '';
      add('打点', `${K}はドラ。1翻を手放してでも${facing ? '安全か速度' : '形と速度'}を取っています。${awkward}${still}`);
    }
    if (alive) add('期待値', trade(rival));
    if (!facing) {
      add('守備', guard(rival));
      // The most dangerous tile still in hand by Miai's own reading, when someone looks fast.
      const held = [...new Set(hand)].map(pai => ({ pai, risk: dealInOf(pai, tiles) ?? 0 })).sort((a, b) => b.risk - a.risk)[0];
      if (held && held.risk >= 0.03) {
        const t = tiles.find(x => x.pai === held.pai);
        const by = t ? t.seats.map((v, i) => ({ i, v: v.reduce((a, b) => a + b, 0) })).sort((a, b) => b.v - a.v)[0].i : 0;
        add('守備', `リーチはなくても${seatName((seat + by + 1) % table.players, table)}がテンパイ気配。手の中で最も危ないのは${tileText(held.pai)}（放銃率${riskText(held.risk)}）で、${kindOf(held.pai) === nameOfIndex(d.kind) ? '危険度が上がる前に今処理します。' : `打${K}は${riskText(pick.dealIn)}。`}`);
      } else if (rival?.discard && rival.discard.kind >= 27 && d.kind < 27 && table.turn >= 4 && !table.riichi.length) {
        add('守備', `${kindText(rival.discard.kind)}は他家のリーチに通りやすい字牌。先に${K}を処理し、安全牌として抱えます。`);
      }
    }
    if (alive) {
      if (pl.shanten === 1) {
        const good = goodDraws(pl, table.visible);
        const mixed = good.length > 0 && good.length < pl.ukeireKinds.length;
        // The shape of the 1-shanten, the way theory books sort it, and the runner-up's when it differs.
        const form = !sevenPairs && regularShanten([...pl.part], pl.melds) === 1 ? oneShantenForm(pl.part, pl.melds, pl.ukeireKinds) : null;
        const rf = form && rival?.leave?.shanten === 1 && regularShanten([...rival.leave.part], rival.leave.melds) === 1 ? oneShantenForm(rival.leave.part, rival.leave.melds, rival.leave.ukeireKinds) : null;
        const formName = (f: { form: Form; spare: number }) => f.form === '完全形' ? '余り牌のない2面子形' : f.form === '余剰牌形' ? `2面子＋余り牌（${kindText(f.spare)}）の形`
          : f.form === 'ヘッドレス' ? '雀頭のないヘッドレス形' : 'くっつき形（3面子1雀頭＋浮き牌2枚）';
        const trait = !form ? '' : form.form === '完全形' ? '余り牌がない分、受けに無駄がない。'
          : form.form === '余剰牌形' ? `${kindText(form.spare)}はテンパイの受けに関わらず、安全牌や変化の種に回せる。`
          : form.form === 'ヘッドレス' ? `ターツが埋まっても雀頭ができてもテンパイする広い形${good.length < pl.ukeireKinds.length ? 'だが、面子が先にできると単騎待ちになりやすい' : ''}。`
          : `浮き牌にくっつけばテンパイなので受けが広い${good.length < pl.ukeireKinds.length ? '反面、愚形テンパイも混ざりやすい' : ''}。`;
        const shape = form ? `切った後は${formName(form)}${rf && rf.form !== form.form ? `（${say(rival!)}なら${formName(rf)}）` : ''}。${trait}` : '';
        if (mixed) add('次の変化', `${shape}${kinds(good.slice(0, 6))}引きなら好形テンパイ。残りの受けは愚形になります。`);
        else if (good.length) add('次の変化', `${shape}どの受けを引いても好形テンパイになる1向聴です。`);
        else add('次の変化', shape + (table.melds > 0 ? 'どこを引いても待ちは4枚以下。良い形への組み替えを見ながら進めます。' : '今の形ではどこを引いても愚形テンパイ。好形への手変わりか、愚形でも曲げるかの判断になります。'));
      } else if (pl.shanten === 0) {
        const imp = improvements(pl.part, pl.melds, table.visible);
        if (furiten(pl)) add('次の変化', '待ちに自分の捨て牌が含まれるフリテン。ロンはできません。');
        if (imp.length) add('次の変化', `${kinds(imp.slice(0, 4).map(x => x.kind))}${imp.length > 4 ? 'など' : ''}引きで待ちが最大${imp[0].total}枚に広がります。`);
      }
    }
  }
  if (!headline) { stance = stance || '総合判断'; headline = `${pick.label}。`; }

  // What the win is made of, and the size of it.
  if (pick.win !== null && pick.winPoints !== null && pick.mangan !== null && pick.win >= 0.03 && stance !== 'ベタオリ' && type !== 'hora') {
    const e = pick.ends;
    const routes = e && pick.win >= 0.08 ? [['リーチ', e.riichiWin], ['副露', e.openWin], ['ダマ', e.damaWin]].map(([n, v]) => ({ n: n as string, v: (v as number) / pick.win! })).filter(x => x.v >= 0.15).sort((a, b) => b.v - a.v) : [];
    const route = type === 'reach' || pl?.shanten === 0 || routes.length === 0 || table.melds > 0 ? '' : routes.length === 1 || routes[0].v >= 0.85 ? `和了はほぼ${routes[0].n}経由。` : `和了の道筋は${routes.map(x => `${x.n}${pct(x.v)}`).join('・')}。`;
    add('打点', `${route}和了時の平均は約${pts(pick.winPoints)}点、満貫以上が${pct(pick.mangan)}。`);
  }
  if (gap < 0.15 && second) add('期待値', `${say(second)}との差はごく小さく、どちらを選んでも大きな損はない。`);
  // The score situation goes near the top in the last two hands, where it decides more than the hand itself.
  const situation: Reason[] = [];
  if (type !== 'hora' && table.scores && table.place !== null) {
    if (table.allLast) situation.push(...allLastReasons(table, pick, stance, facing).filter(Boolean).map(text => ({ topic: '点棒状況' as Topic, text })));
    else if (table.lastTwo) { const t = lastTwoText(table); if (t) situation.push({ topic: '点棒状況', text: t }); }
    else if (table.place === 1 && ['押し', '先制リーチ', '追っかけリーチ'].includes(stance) && facing)
      situation.push({ topic: '点棒状況', text: 'トップ目でも、まだ局数が残る平場。着順を守りに行くより、この局の収支を大きくする方を取る。' });
    // Someone about to go bust ends the game early: the hand is played with placement in mind like an all-last.
    const bust = table.allLast ? undefined : table.scores.map((v, s) => ({ v, s })).filter(x => x.s !== seat && x.v < 2000).sort((a, b) => a.v - b.v)[0];
    if (bust) situation.push({ topic: '点棒状況', text: `${seatName(bust.s, table)}の持ち点が${comma(bust.v)}点で飛び寸前。誰かが飛べばその場で終局なので、平場より着順の比重が重い。` });
  }
  // Sticks on the table are paid to the winner on top of the hand.
  if (!table.allLast && table.kyotaku >= 2 && ['押し', '先制リーチ', '追っかけリーチ', '鳴き', '無理なく前進'].includes(stance) && (pick.win ?? 0) >= 0.1)
    add('点棒状況', `場に供託${table.kyotaku}本（${comma(table.kyotaku * 1000)}点）。和了ればこの分が上乗せされるので、和了に向かう価値が上がる。`);
  if (situation.length) {
    // Keep a score reason already written (riichi stick) next to the new ones.
    const own = reasons.filter(r => r.topic === '点棒状況');
    const rest = reasons.filter(r => r.topic !== '点棒状況');
    const at = Math.min(2, rest.length);
    reasons.splice(0, reasons.length, ...rest.slice(0, at), ...situation, ...own, ...rest.slice(at));
  }
  const danger = tiles.filter(t => hand.includes(t.pai)).map(t => {
    const seats = t.seats.map(s => s.reduce((a, b) => a + b, 0) / UNIT);
    return { pai: t.pai, seats, total: seats.reduce((a, b) => a + b, 0) };
  }).sort((a, b) => a.total - b.total);
  return { stance, headline, pick, others, reasons: reasons.slice(0, 7), now, context, closeness, danger };
}

/** Miai's first choice without the explanation: its label, how often, the expected pt, and the tile it cuts. */
export function firstChoice(result: StepAnalysisResult, bot: string): { label: string; p: number; pt: number | null; pai: string | null } | null {
  const at = fromMiai(result, bot);
  if (!at) return null;
  const o = at.decision.options[0], first = at.decision.speculative_discards;
  return { label: optionLabel(o, first), p: o.p, pt: o.reward === null ? null : o.reward / REWARD_UNIT,
    pai: o.event.type === 'dahai' ? o.event.pai! : o.event.type === 'reach' ? first[0].event.pai! : null };
}
