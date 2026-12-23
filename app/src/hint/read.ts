// Reading a hand the way strong players talk about it: blocks, floating tiles, wait shapes and tile safety.
// Pure counting on kinds 0..33 (m, p, s, honours); no figure here comes from Miai.
import { shanten, ukeire } from './explain.ts';

export type BlockType = '順子' | '刻子' | '対子' | '両面' | '嵌張' | '辺張' | '浮き牌';
export interface Block { type: BlockType; kinds: number[] }

const SETS: BlockType[] = ['順子', '刻子'];
const SHAPES: BlockType[] = ['両面', '嵌張', '辺張'];
export const isSet = (b: Block) => SETS.includes(b.type);
export const isShape = (b: Block) => SHAPES.includes(b.type);

/** The hand split into its best blocks. `loose`: a kind to leave floating when equally good splits allow it. */
export function blocksOf(hand: readonly number[], melds: number, loose = -1): Block[] {
  const c = [...hand];
  let best: Block[] = [];
  let bestScore = -Infinity;
  const cur: Block[] = [];
  const score = (): number => {
    const sets = cur.filter(isSet).length;
    const room = Math.max(0, 4 - melds - sets);
    const pairs = cur.filter(b => b.type === '対子').length;
    const vals: number[] = cur.filter(isShape).map(b => (b.type === '両面' ? 104 : b.type === '嵌張' ? 101 : 100));
    for (let i = 1; i < pairs; i++) vals.push(102);
    vals.sort((a, b) => b - a);
    let s = sets * 200 + (pairs > 0 ? 103 : 0);
    vals.forEach((v, i) => { s += i < room ? v : 3; });
    if (cur.some(b => b.type === '浮き牌' && b.kinds[0] === loose)) s += 0.5;
    return s;
  };
  const walk = (from: number): void => {
    let i = from;
    while (i < 34 && c[i] === 0) i++;
    if (i >= 34) {
      const s = score();
      if (s > bestScore) { bestScore = s; best = [...cur]; }
      return;
    }
    const pos = i < 27 ? i % 9 : 9;
    const take = (type: BlockType, kinds: number[]) => {
      if (kinds.some(k => c[k] < kinds.filter(x => x === k).length)) return;
      for (const k of kinds) c[k]--;
      cur.push({ type, kinds });
      walk(i);
      cur.pop();
      for (const k of kinds) c[k]++;
    };
    take('刻子', [i, i, i]);
    if (pos <= 6) take('順子', [i, i + 1, i + 2]);
    if (pos <= 7) take(pos === 0 || pos === 7 ? '辺張' : '両面', [i, i + 1]);
    if (pos <= 6) take('嵌張', [i, i + 2]);
    take('対子', [i, i]);
    take('浮き牌', [i]);
  };
  walk(0);
  return best;
}

/** The tiles that turn a floating tile into a two-sided shape, best first. */
export function twoSided(kind: number): number[] {
  if (kind >= 27) return [];
  const n = kind % 9;
  const out: number[] = [];
  if (n >= 2 && n <= 7) out.push(kind - 1);
  if (n >= 1 && n <= 6) out.push(kind + 1);
  return out;
}

/** What a tenpai hand waits on, named. `c` holds the 13-tile part. */
export function waitShape(c: readonly number[], melds: number, waits: readonly number[]): string {
  if (waits.length === 0) return '待ちなし';
  if (waits.length >= 3) return `${waits.length}面張`;
  if (waits.length === 2) {
    const [a, b] = waits;
    if (a < 27 && Math.floor(a / 9) === Math.floor(b / 9) && b - a === 3) return '両面';
    return c[a] >= 2 && c[b] >= 2 ? 'シャンポン' : '変則2面待ち';
  }
  const w = waits[0];
  const rest = [...c];
  if (w < 27) {
    const p = w % 9;
    const complete = (x: number, y: number) => {
      if (rest[x] === 0 || rest[y] === 0) return false;
      rest[x]--; rest[y]--;
      const done = shanten(rest, melds + 1) === -1;
      rest[x]++; rest[y]++;
      return done;
    };
    if (p >= 1 && p <= 7 && complete(w - 1, w + 1)) return 'カンチャン';
    if (p === 2 && complete(w - 2, w - 1)) return 'ペンチャン';
    if (p === 6 && complete(w + 1, w + 2)) return 'ペンチャン';
  }
  return c[w] >= 2 ? 'シャンポン' : '単騎';
}

/** Draws that let a tenpai hand swap to a clearly wider wait (three tiles or more wider). */
export function improvements(part: readonly number[], melds: number, visible: readonly number[]): { kind: number; total: number }[] {
  const c = [...part];
  const now = ukeire(c, melds, [...visible]);
  if (now.s !== 0) return [];
  const waits = new Set(now.tiles.map(t => t.i));
  const out: { kind: number; total: number }[] = [];
  for (let k = 0; k < 34; k++) {
    if (c[k] >= 4 || visible[k] >= 4 || waits.has(k)) continue;
    c[k]++;
    const seen = [...visible];
    seen[k]++;
    let best = 0;
    for (let j = 0; j < 34; j++) {
      if (c[j] === 0 || j === k) continue;
      c[j]--;
      if (shanten(c, melds) === 0) best = Math.max(best, ukeire(c, melds, seen).total);
      c[j]++;
    }
    c[k]--;
    if (best >= now.total + 3) out.push({ kind: k, total: best });
  }
  return out.sort((a, b) => b.total - a.total);
}

/** How strong a floating tile is, weakest 0: guest wind, 1 or 9, value honour, 2 or 8, 3 or 7, 4 to 6 (red fives favour the middle). */
export function floatRank(kind: number, valueHonour: boolean): number {
  if (kind >= 27) return valueHonour ? 2 : 0;
  const n = kind % 9;
  return n === 0 || n === 8 ? 1 : n === 1 || n === 7 ? 3 : n === 2 || n === 6 ? 4 : 5;
}
export const FLOAT_NAMES = ['客風牌', '一九牌', '役牌', '二八牌', '三七牌', '四〜六'];

/** How strong a two-tile shape is: edge 0, outer closed wait 1 (13 79 24 68), inner closed wait 2 (35 46 57), two-sided 3.
 *  The fraction ranks within a step by how well the shape takes a red five (24 over 13, 46 over 35, 34 over 45 over 23). */
export function shapeRank(b: Block): number {
  const lo = b.kinds[0] % 9;
  if (b.type === '辺張') return 0;
  if (b.type === '嵌張') return lo === 0 || lo === 6 ? 1 : lo === 1 || lo === 5 ? 1.2 : lo === 3 ? 2.2 : 2;
  if (b.type === '両面') return lo === 1 || lo === 6 ? 3 : lo === 2 || lo === 5 ? 3.2 : 3.1;
  return -1;
}
export const shapeName = (b: Block) => {
  const r = shapeRank(b);
  return r === 0 ? '辺張' : r < 2 ? '外側の嵌張' : r < 3 ? '内側の嵌張' : '両面';
};

export type Form = '完全形' | '余剰牌形' | 'ヘッドレス' | 'くっつき';

/** A regular 1-shanten 13-tile part by the four shapes theory books sort it into, and the spare tile of the surplus form.
 *  `accept`: the kinds that make it tenpai; a floating tile is spare when every one of them still does without it. */
export function oneShantenForm(part: readonly number[], melds: number, accept: readonly number[]): { form: Form; spare: number } | null {
  const c = [...part];
  const blocks = blocksOf(c, melds);
  const sets = blocks.filter(isSet).length + melds;
  const pairs = blocks.filter(b => b.type === '対子').length;
  if (sets >= 3) return { form: pairs === 0 ? 'ヘッドレス' : 'くっつき', spare: -1 };
  if (sets !== 2 || pairs === 0 || accept.length === 0) return null;
  for (const b of blocks) {
    if (b.type !== '浮き牌') continue;
    const f = b.kinds[0];
    c[f]--;
    const spare = accept.every(t => { c[t]++; const ok = shanten(c, melds) === 0; c[t]--; return ok; });
    c[f]++;
    if (spare) return { form: '余剰牌形', spare: f };
  }
  return { form: '完全形', spare: -1 };
}

/** What the river adds to a tile's reading against one riichi: dora, early discards it lies outside of, the declared tile's suji,
 *  how many copies of an honour are out. Facts only; the danger itself is Miai's figure. */
export function safetyNotes(kind: number, read: Safety, riichi: { early: readonly number[]; declared: number }, dora: readonly number[], visible: readonly number[], own: number): string[] {
  const notes: string[] = [];
  if (read === '現物') return notes;
  if (dora.includes(kind)) notes.push('ドラ');
  else if (kind < 27 && dora.some(d => d < 27 && Math.floor(d / 9) === Math.floor(kind / 9) && Math.abs(d - kind) <= 2)) notes.push('ドラそば');
  if (kind >= 27) {
    const out = visible[kind] - own;
    notes.push(visible[kind] >= 4 ? '4枚見え' : visible[kind] >= 3 ? '3枚見えで単騎か国士にしか当たらない' : out >= 2 ? '2枚切れ' : out === 0 ? '生牌' : '1枚切れ');
    return notes;
  }
  if (['無スジ', '片スジ', 'ワンチャンス'].includes(read)) {
    const n = kind % 9;
    const e = riichi.early.find(x => x < 27 && Math.floor(x / 9) === Math.floor(kind / 9) && x % 9 >= 1 && x % 9 <= 7 && x % 9 !== 4
      && (x % 9 < 4 ? n < x % 9 && n >= x % 9 - 2 : n > x % 9 && n <= x % 9 + 2));
    if (e !== undefined) notes.push(`序盤に切られた${e % 9 + 1}${'萬筒索'[Math.floor(e / 9)]}の外側`);
  }
  const d = riichi.declared;
  if (read === 'スジ' && d >= 0 && d < 27 && Math.floor(d / 9) === Math.floor(kind / 9) && Math.abs(d - kind) === 3) notes.push('宣言牌のスジ');
  return notes;
}

export type Safety = '現物' | 'スジ' | '片スジ' | '無スジ' | 'ノーチャンス' | 'ワンチャンス' | '字牌';

/** How a kind reads against one riichi, given what it cannot win on (`safe`) and every copy in sight. */
export function safetyAgainst(kind: number, safe: ReadonlySet<number>, visible: readonly number[]): Safety {
  if (safe.has(kind)) return '現物';
  if (kind >= 27) return '字牌';
  const n = kind % 9;
  // The two-sided shapes that would win on it, each with the other tile it waits on.
  const shapes: { other: number; parts: [number, number] }[] = [];
  if (n <= 5) shapes.push({ other: kind + 3, parts: [kind + 1, kind + 2] });
  if (n >= 3) shapes.push({ other: kind - 3, parts: [kind - 1, kind - 2] });
  const open = shapes.filter(s => !safe.has(s.other));
  if (open.length === 0) return 'スジ';
  const copies = (s: { parts: [number, number] }) => Math.min(...s.parts.map(k => 4 - visible[k]));
  if (open.every(s => copies(s) <= 0)) return 'ノーチャンス';
  if (open.every(s => copies(s) <= 1)) return 'ワンチャンス';
  return open.length < shapes.length ? '片スジ' : '無スジ';
}
