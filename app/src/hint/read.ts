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
