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

/** Miai's answer at a decision as the explanation reads it: options (a riichi folded into one option with its discards) and deal-in per tile. */
export function fromMiai(r: StepAnalysisResult): { decision: ReviewDecision; tiles: HeldTile[] } | null {
  if (!r.top_k.length) return null;
  const scale = (o: number[] | undefined) => (o ?? []).map(x => x * 10000);
  const options: ReviewOption[] = [];
  const reach: ReviewOption[] = [];
  for (const c of r.top_k) {
    const m = (c.mjai ?? { type: 'none' }) as MjaiEvent;
    if (m.type === 'reach_dahai') reach.push({ event: { type: 'dahai', actor: m.actor, pai: m.pai }, p: c.prob, classes: scale(c.outcome), reward: null });
    else options.push({ event: m, p: c.prob, classes: scale(c.outcome), reward: null });
  }
  reach.sort((a, b) => b.p - a.p);
  if (reach.length) options.push({ event: { type: 'reach', actor: reach[0].event.actor }, p: reach.reduce((a, o) => a + o.p, 0), classes: reach[0].classes, reward: null });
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

function regularShanten(c: number[], melds: number): number {
  let best = 8;
  const scan = (i: number, sets: number, partials: number, pair: number): void => {
    while (i < 34 && c[i] === 0) i++;
    if (i >= 34) {
      const s = sets + melds;
      const p = Math.min(partials, 4 - s);
      best = Math.min(best, 8 - 2 * s - p - pair);
      return;
    }
    const suited = i < 27;
    const pos = i % 9;
    if (c[i] >= 3) { c[i] -= 3; scan(i, sets + 1, partials, pair); c[i] += 3; }
    if (suited && pos <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--; scan(i, sets + 1, partials, pair); c[i]++; c[i + 1]++; c[i + 2]++;
    }
    if (c[i] >= 2) { c[i] -= 2; scan(i, sets, partials + 1, pair); c[i] += 2; }
    if (suited && pos <= 7 && c[i + 1] > 0) { c[i]--; c[i + 1]--; scan(i, sets, partials + 1, pair); c[i]++; c[i + 1]++; }
    if (suited && pos <= 6 && c[i + 2] > 0) { c[i]--; c[i + 2]--; scan(i, sets, partials + 1, pair); c[i]++; c[i + 2]++; }
    c[i]--; scan(i, sets, partials, pair); c[i]++;
  };
  scan(0, 0, 0, 0);
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) { c[i] -= 2; scan(0, 0, 0, 1); c[i] += 2; }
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
  riichi: { seat: number; safe: Set<number>; dealer: boolean }[];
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
      if (pendingRiichi === e.actor) { riichiSeats.push(e.actor); after.set(e.actor, new Set()); pendingRiichi = null; }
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
    allLast: bakaze >= 1 && kyokuNo === players,
  };
}

// ----- reading one choice -----

type Safety = '現物' | 'スジ' | '字牌' | '無スジ';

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
  win: number | null;
  /** Miai's average points when this choice wins, and its chance of mangan or more given a win. */
  winPoints: number | null;
  mangan: number | null;
  dealIn: number | null;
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
    dora, tanyao, yakuhai,
  };
}

function safetyOf(kind: number, table: Table): Safety[] {
  return table.riichi.map(({ safe }) => {
    if (safe.has(kind)) return '現物';
    if (kind >= 27) return '字牌';
    const n = kind % 9;
    const lower = n >= 3 ? safe.has(kind - 3) : true;
    const upper = n <= 5 ? safe.has(kind + 3) : true;
    return lower && upper ? 'スジ' : '無スジ';
  });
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
    ...figures,
    dealIn: dealInOf(discardPai, tiles),
    shanten: type === 'hora' ? -1 : leave?.shanten ?? null,
    ukeire: leave?.ukeire ?? null,
    ukeireTiles: (leave === null ? [] : leave.shanten === 0 ? leave.waitKinds : leave.ukeireKinds).map(kindText),
    leave,
    discard,
  };
}

export const shantenText = (s: number | null): string => (s === null ? '—' : s < 0 ? '和了' : s === 0 ? '聴牌' : `${s}向聴`);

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

export type Topic = '狙い' | '方針' | '牌効率' | '形' | '打点' | '安全度' | '押し引き' | '点数状況' | '評価';

export interface Reason { topic: Topic; text: string }

export interface Explanation {
  /** The decision named the way players name it: 押し, ベタオリ, 牌効率どおり, 打点重視, リーチ, ダマ… */
  stance: string;
  pick: OptionLine;
  others: OptionLine[];
  reasons: Reason[];
  /** Short principles of modern theory that this decision follows, each with where it comes from. */
  theory: string[];
  /** The hand now and the table: round, turn, place. */
  now: string;
  context: string;
  /** How close the call is: Miai's own preference. */
  closeness: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const pts = (x: number) => `${Math.round(x / 100) * 100}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const phase = (turn: number) => (turn <= 5 ? '序盤' : turn <= 11 ? '中盤' : '終盤');
const waitText = (l: Leave) => `${l.waitKinds.map(kindText).join('・')}待ち（残り${l.ukeire}枚）`;
const strongWait = (l: Leave) => l.waitKinds.length >= 2 && l.ukeire >= 5;
const riskText = (x: number | null) => (x === null ? '—' : x < 0.01 ? '1%未満' : `約${pct(x)}`);

const THEORY = {
  tenpaiPush: 'テンパイは押せる場面が多い。自分の和了は「ツモ・リーチ者からのロン・他家からのロン」と道が複数あるのに対し、放銃はリーチ者へのロンだけ。良形や高打点なら基本は押し。（ネマタ『現代麻雀技術論』の考え方）',
  oneShantenFold: '1向聴でリーチを受けた時に押すのは「受け入れが広い・打点が高い・巡目が浅い」が揃う時が目安。それ以外は降りが基本。（ネマタ／『新 科学する麻雀』の天鳳データ）',
  farFold: '2向聴以上でリーチを受けたら、ほぼベタオリ。中途半端に回すより、安全な牌を切り続けた方が損が少ない。（『科学する麻雀』系の統計）',
  decide: '先に「押すか降りるか」を決め、それから切る牌を選ぶ。どっちつかずの打牌が一番損。（ネマタ）',
  sokuri: '先制テンパイは即リーチが基本。良形なら安手でもリーチ、愚形でも多くはリーチが得。（『科学する麻雀』系の統計）',
  dama: 'ダマが勝るのは、すでに跳満級で和了率を落としたくない時や、大きくリードしていて早く局を進めたい時など。（『科学する麻雀』系の統計）',
  efficiency: '受け入れ枚数が近いなら、テンパイした時に両面以上の良い待ちになりやすい形を残す（良形変化を重視）。',
  value: 'ドラ・赤・役は打点を大きく上げる。受け入れが少し減っても、打点が上がるなら残す価値がある。',
  safeKeep: '強いAIは安全牌を手元に残すのがうまい（Microsoft の Suphx 論文）。手が遅いうちは、効率を少し落としても将来の安全牌を持っておく。',
  isolated: '序盤の孤立牌は、価値の低いものから処理する（端牌・オタ風 → 役牌 → 中張牌が目安。役牌は重なれば役になる）。',
  callFast: '鳴いて役が確定し、テンパイがぐっと近づくなら鳴き。（『新 科学する麻雀』の鳴き基準）',
  callWait: '門前でリーチ・ピンフ・タンヤオなどが見込め、手が間に合いそうなら鳴かずに我慢。（『新 科学する麻雀』の鳴き基準）',
  placement: 'Miai の期待値は「この局の点数」ではなく、順位点まで含めた最終成績で評価している（Suphx など強いAIに共通の方式）。',
  close: 'AIの推奨は「その手を選ぶ割合」。割合が拮抗している時は、どちらでも大差ない。',
};

export function explain(result: StepAnalysisResult, events: readonly MjaiEvent[], seat: number, hand: string[]): Explanation | null {
  memo = new Map();
  const at = fromMiai(result);
  if (at === null) return null;
  const { decision, tiles } = at;
  const table = readTable(events, seat, hand);
  const options = distinct([...decision.options].sort((a, b) => b.p - a.p));
  const pickOption = options[0];
  const lines = options.slice(0, 6).map(o => lineOf(o, pickOption, decision, tiles, table));
  const pick = lines[0];
  const others = lines.slice(1, 4);
  const second = others[0];

  // The table.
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
  const theory: string[] = [];
  const add = (topic: Topic, text: string) => reasons.push({ topic, text });

  // How sure Miai is.
  const gap = second === undefined ? 1 : pick.p - second.p;
  const closeness = second === undefined ? 'ほぼ一択'
    : pick.p >= 0.85 ? `ほぼ一択（Miai の選択率 ${pct(pick.p)}）`
    : gap >= 0.3 ? `はっきり優勢（${pct(pick.p)} 対 2番手 ${pct(second.p)}）`
    : `僅差（${pct(pick.p)} 対 2番手「${second.label}」${pct(second.p)}）`;
  if (second !== undefined && gap < 0.15) theory.push(THEORY.close);

  // The discards and their leaves.
  const discards = lines.filter(l => l.leave !== null && l.discard !== null);
  const minShanten = discards.length > 0 ? Math.min(...discards.map(l => l.leave!.shanten)) : null;
  const maxUkeire = minShanten === null ? null : Math.max(...discards.filter(l => l.leave!.shanten === minShanten).map(l => l.leave!.ukeire));
  const efficient = discards.find(l => l.leave!.shanten === minShanten && l.leave!.ukeire === maxUkeire) ?? null;
  const dealIns = lines.map(l => l.dealIn).filter((x): x is number => x !== null);
  const safest = dealIns.length > 0 ? Math.min(...dealIns) : null;

  let stance = '';
  const pl = pick.leave;
  const type = pick.type;

  if (type === 'hora') {
    stance = '和了';
    add('方針', '和了できます。Miai はここで和了るのが最善と見ています。');
  } else if (type === 'ryukyoku') {
    stance = '流局を選ぶ';
    add('方針', '九種九牌で流します。この配牌から和了を目指すより、流して仕切り直す方が得と見ています。');
  } else if (type === 'reach' && pl !== null) {
    stance = 'リーチ';
    const shape = strongWait(pl) ? '良形' : '愚形';
    add('方針', `リーチをかけます。${waitText(pl)}で${shape}です。`);
    if (table.riichi.length === 0) {
      add('押し引き', `先制リーチなので、相手に「押すか降りるか」の判断を迫れます。${shape === '愚形' ? '愚形でも先手を取る価値が大きいと見ています。' : ''}`);
      theory.push(THEORY.sokuri);
    } else {
      add('押し引き', `すでにリーチがありますが、${shape}テンパイなので追いかけて勝負する方が得と判断しています。`);
      theory.push(THEORY.tenpaiPush);
    }
    const damaLine = lines.find(l => l.type === 'dahai' && l.leave?.shanten === 0);
    if (damaLine && pick.win !== null && damaLine.win !== null && pick.winPoints !== null && damaLine.winPoints !== null) {
      add('打点', `ダマと比べると、和了率は ${pct(damaLine.win)} → ${pct(pick.win)}、和了時の平均打点は 約${pts(damaLine.winPoints)} → 約${pts(pick.winPoints)}点。打点が上がる分が勝ります。`);
    }
  } else if (type === 'dahai' && pl !== null && pl.shanten === 0 && lines.some(l => l.type === 'reach')) {
    stance = 'ダマテン';
    const riichiLine = lines.find(l => l.type === 'reach')!;
    add('方針', `テンパイですがリーチはかけず、ダマで待ちます（${waitText(pl)}）。`);
    if (pick.win !== null && riichiLine.win !== null) add('打点', `ダマの和了率 ${pct(pick.win)} に対し、リーチだと ${pct(riichiLine.win)}。${pick.winPoints !== null ? `ダマでも和了時の平均打点が 約${pts(pick.winPoints)}点あり、` : ''}出和了りしやすさを優先しています。`);
    theory.push(THEORY.dama);
  } else if (type === 'none') {
    stance = '鳴かない';
    const call = lines.find(l => l.type === 'chi' || l.type === 'pon');
    add('方針', `${call ? `「${call.label}」はせず、` : ''}門前で手を進めます。`);
    if (call?.leave && pl) add('牌効率', `鳴けば${shantenText(call.leave.shanten)}になりますが、今の${shantenText(pl.shanten)}（受け入れ${pl.ukeire}枚）から門前で進めても間に合うと見ています。`);
    if (call && pick.winPoints !== null && call.winPoints !== null) add('打点', `和了時の平均打点は、門前なら 約${pts(pick.winPoints)}点、鳴くと 約${pts(call.winPoints)}点。`);
    theory.push(THEORY.callWait);
  } else if ((type === 'chi' || type === 'pon') && pl !== null) {
    stance = '鳴く';
    add('方針', `${pick.label}して、手を早く進めます。鳴いた後は${shantenText(pl.shanten)}（受け入れ${pl.ukeire}枚）。`);
    const skip = lines.find(l => l.type === 'none');
    if (skip?.leave) add('牌効率', `鳴かなければ${shantenText(skip.leave.shanten)}のまま。ここで一歩進める価値が大きいと見ています。`);
    if (pl.yakuhai > 0 || pl.tanyao) add('打点', `${pl.yakuhai > 0 ? '役牌' : 'タンヤオ'}で役が確保できます。`);
    if (pick.win !== null && skip !== undefined && skip.win !== null) add('牌効率', `和了率は ${pct(skip.win)} → ${pct(pick.win)} に上がります。`);
    theory.push(THEORY.callFast);
  } else if (pl !== null && pick.discard !== null) {
    const d = pick.discard;
    const facing = table.riichi.length > 0;
    if (facing) {
      // Push or fold: the first question when someone is in riichi.
      const keepsPace = minShanten !== null && pl.shanten === minShanten;
      const risky = pick.dealIn !== null && safest !== null && pick.dealIn - safest >= 0.02;
      const safetyWord = d.safety.length === 0 ? '' : d.safety.every(s => s === d.safety[0]) ? d.safety[0] : d.safety.join('・');
      if (!keepsPace && pick.dealIn !== null && safest !== null && pick.dealIn - safest < 0.01) {
        stance = 'ベタオリ';
        add('方針', `リーチに対して降ります。${kindText(d.kind)}は${safetyWord ? `${safetyWord}で、` : ''}候補の中で最も安全な部類です（放銃率 ${riskText(pick.dealIn)}）。`);
        theory.push(sNow >= 2 ? THEORY.farFold : THEORY.oneShantenFold);
        if (efficient && efficient !== pick && efficient.dealIn !== null) add('押し引き', `手を進める「${efficient.label}」は放銃率 ${riskText(efficient.dealIn)}。今の手（${shantenText(sNow)}）では、その危険に見合う和了が見込めません。`);
      } else if (risky && keepsPace) {
        stance = '押し';
        add('方針', `リーチに対して押します。${kindText(d.kind)}は${safetyWord}で放銃率は${riskText(pick.dealIn)}ありますが、手を${shantenText(pl.shanten)}で保ちます。`);
        if (pl.shanten === 0) { add('押し引き', `テンパイ（${waitText(pl)}）なので、勝負する価値があると判断しています。`); theory.push(THEORY.tenpaiPush); }
        else { add('押し引き', `受け入れ${pl.ukeire}枚${pick.winPoints !== null ? `・和了時の平均打点 約${pts(pick.winPoints)}点` : ''}と手に価値があるため押しています。`); theory.push(THEORY.oneShantenFold); }
      } else if (keepsPace) {
        stance = '安全に前進';
        add('方針', `リーチを受けていますが、${kindText(d.kind)}は${safetyWord || '比較的安全'}（放銃率 ${riskText(pick.dealIn)}）で、手も進みます。安全と前進を両立できる一打です。`);
      } else {
        stance = '回し打ち';
        add('方針', `リーチに対して、危ない牌は止めつつ、安全寄りの牌で手を崩しきらずに進めます（${shantenText(pl.shanten)}）。`);
        theory.push(THEORY.decide);
      }
      if (table.riichi.some(r => r.dealer)) add('押し引き', '親リーチなので、放銃した時の失点が大きい点も考慮されています。');
    } else if (efficient !== null && pick !== efficient && efficient.leave !== null) {
      // Not the widest acceptance: say what Miai bought with it.
      const e = efficient.leave;
      const ed = efficient.discard!;
      add('牌効率', pl.shanten > e.shanten
        ? `あえて${shantenText(pl.shanten)}に戻します（「${efficient.label}」なら${shantenText(e.shanten)}）。それでも Miai はこちらを選んでいます。`
        : `受け入れ最大は「${efficient.label}」（${e.ukeire}枚）で、こちらは${pl.ukeire}枚。それでも Miai はこちらを選んでいます。`);
      const why: string[] = [];
      if (pl.dora > e.dora) { why.push('打点'); add('打点', `「${efficient.label}」だとドラ${ed.dora ? `の${kindText(ed.kind)}` : '・赤'}を手放します。こちらはドラを${pl.dora}枚残せます。`); theory.push(THEORY.value); }
      if (pl.tanyao && !e.tanyao) { why.push('打点'); add('打点', 'こちらはタンヤオが見えます。役があれば鳴いても和了れ、打点も上がります。'); theory.push(THEORY.value); }
      if (pl.yakuhai > e.yakuhai) { why.push('打点'); add('打点', '役牌の対子を残し、役を確保しています。'); }
      if (pl.goodShape !== null && e.goodShape !== null && pl.goodShape - e.goodShape >= 0.1) {
        why.push('形');
        add('形', `テンパイした時に良い待ち（2種以上・残り5枚以上）になる割合が ${pct(pl.goodShape)}（「${efficient.label}」は ${pct(e.goodShape)}）。枚数より待ちの質を取っています。`);
        theory.push(THEORY.efficiency);
      }
      if (ed.kind >= 27 && d.kind < 27 && table.turn >= 4) {
        why.push('安全度');
        add('安全度', `「${efficient.label}」で切る${kindText(ed.kind)}は、誰かがリーチした時の安全牌になります。危ない数牌を先に処理し、字牌を守備用に残しています。`);
        theory.push(THEORY.safeKeep);
      }
      if (pick.win !== null && efficient.win !== null && pick.winPoints !== null && efficient.winPoints !== null) {
        add('評価', `Miai の見立て：和了率 ${pct(pick.win)}（「${efficient.label}」は ${pct(efficient.win)}）、和了時の平均打点 約${pts(pick.winPoints)}点（同 約${pts(efficient.winPoints)}点）。`);
      }
      stance = why.includes('打点') ? '打点重視' : why.includes('形') ? '形重視' : why.includes('安全度') ? '守備も意識' : '総合判断';
      if (why.length === 0) add('評価', '枚数・ドラ・待ちの形では説明しきれない差です。Miai は和了の取りやすさや順位まで含めた総合評価で、こちらを上と見ています。');
    } else {
      stance = '牌効率どおり';
      add('牌効率', `受け入れが最も広い一打です。切った後は${shantenText(pl.shanten)}、受け入れ${pl.ukeire}枚（${pl.ukeireKinds.length}種）。`);
      if (pl.shanten === 0) add('形', `${waitText(pl)}。${strongWait(pl) ? '良形です。' : '愚形ですが、ほかの形よりはまし。'}`);
      if (pl.goodShape !== null) add('形', `テンパイした時に良い待ちになる割合は およそ${pct(pl.goodShape)}。`);
      if (d.isolated && table.turn <= 6) {
        const what = d.kind >= 27
          ? ([31, 32, 33, table.roundWind, table.seatWind].includes(d.kind) ? '孤立した役牌' : '孤立したオタ風')
          : (d.kind % 9 === 0 || d.kind % 9 === 8) ? '孤立した端牌' : '孤立牌';
        add('牌効率', `${kindText(d.kind)}は${what}で、手の中で一番役に立っていない牌です。`);
        theory.push(THEORY.isolated);
      }
      if (second?.leave && second.leave.shanten === pl.shanten && second.leave.ukeire < pl.ukeire) {
        add('牌効率', `2番手「${second.label}」は受け入れ${second.leave.ukeire}枚。差は ${pl.ukeire - second.leave.ukeire} 枚です。`);
      }
    }
    if (!facing && d.dora) add('打点', `${kindText(d.kind)}はドラですが、手の形を優先して切っています。`);
  }

  // 狙い: the yaku the hand leans to, and where the chosen tile stands.
  const yakuhaiKinds = [31, 32, 33, table.roundWind, table.seatWind];
  const planNames = (ps: Plan[]) => ps.map(x => x.name).join('・');
  if (pick.discard !== null && pl !== null && table.riichi.every(r => r.seat !== seat)) {
    const k = pick.discard.kind;
    const before = plansOf(c, table.meldSets, yakuhaiKinds, table.visible);
    const c2 = [...c]; c2[k]--;
    const after = plansOf(c2, table.meldSets, yakuhaiKinds, table.visible);
    const K = kindText(k);
    if (before.length === 0) {
      if (table.melds > 0) add('狙い', '鳴いていますが、はっきりした役の形が見えません。役が無いと和了れないので、役を作れるかが鍵です。');
      else if (pl.shanten >= 1) add('狙い', 'はっきりした役の狙いはまだありません。門前でリーチ・ツモと、ドラ・赤で打点を作る手です。');
    } else {
      const used = before.filter(x => x.uses(k));
      const lost = used.filter(x => !after.some(y => y.name === x.name));
      const head = `狙える役：${planNames(before)}。`;
      if (used.length === 0) add('狙い', `${head}打${K}はどの狙いにも使わない牌なので、狙いを崩さずに切れます。`);
      else if (lost.length > 0) {
        const kept = before.filter(x => !lost.includes(x));
        add('狙い', `${head}打${K}で${planNames(lost)}は見切り、${kept.length ? planNames(kept) : '手の広さ'}を優先しています。`);
      } else add('狙い', `${head}打${K}は${planNames(used)}にも使える牌ですが、切っても狙いの形は残ります。`);
      const gained = after.filter(y => !before.some(x => x.name === y.name));
      if (gained.length) add('狙い', `切った後は${planNames(gained)}も見えてきます。`);
    }
  } else if ((type === 'chi' || type === 'pon') && pick.leave !== null) {
    const consumed = options[0].event.consumed ?? [];
    const cc = [...c];
    for (const t of consumed) { const i = indexOf(t); if (i >= 0) cc[i]--; }
    const called = options[0].event.pai ? indexOf(options[0].event.pai) : -1;
    const meld: MeldSet = { type, kinds: [...consumed.map(indexOf), called].filter(i => i >= 0) };
    const after = plansOf(cc, [...table.meldSets, meld], yakuhaiKinds, table.visible);
    add('狙い', after.length ? `鳴いた後の役の狙い：${planNames(after)}。` : '鳴いた後の役がはっきりしません。役なしにならないか注意が必要です。');
  }

  // 打点: Miai's point distribution when the hand wins.
  if (pick.win !== null && pick.winPoints !== null && pick.mangan !== null && pick.win >= 0.03) {
    add('打点', `この選択から和了したときの平均は約${pts(pick.winPoints)}点、そのうち満貫以上になる確率は${pct(pick.mangan)}（この局に満貫以上で和了する確率 ${pct(pick.win * pick.mangan)}）。`);
    const big = lines.filter(l => l !== pick && l.mangan !== null && l.win !== null && l.p >= 0.02).sort((a, b) => b.mangan! - a.mangan!)[0];
    if (big && big.mangan! - pick.mangan >= 0.1) {
      add('打点', `「${big.label}」なら満貫以上が${pct(big.mangan!)}と高くなりますが、和了率は${pct(big.win!)}（こちらは${pct(pick.win)}）。Miai は和了しやすさを取っています。`);
    } else if (big && pick.mangan - big.mangan! >= 0.1) {
      add('打点', `「${big.label}」より満貫以上の確率が高い（${pct(big.mangan!)} → ${pct(pick.mangan)}）一打です。`);
    }
  }

  // Miai's figures against the runner-up.
  if (second !== undefined && second.worth !== null) {
    add('評価', Math.abs(second.worth) >= 0.05
      ? `2番手「${second.label}」より、最終成績の期待値が ${Math.abs(second.worth).toFixed(1)}pt 高い判断です。`
      : `2番手「${second.label}」とは期待値がほぼ同じ。どちらを選んでも大きな差はありません。`);
  }
  if (table.allLast && table.place !== null) {
    add('点数状況', `オーラス・${table.place}位。Miai は順位点まで含めて判断しているため、着順を守る・上げる意図が入っています。`);
    theory.push(THEORY.placement);
  }
  if (table.callers.length > 0 && table.riichi.length === 0) add('押し引き', `2副露以上の相手が${table.callers.length}人います。手が早い相手への危険度も考慮されています。`);
  return { stance, pick, others, reasons, theory: [...new Set(theory)], now, context, closeness };
}
