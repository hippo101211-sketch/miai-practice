// Where the hand is: of the pale strips found, the one the reader is surest about, with its corners nudged until the tiles read best.
import type { Pixels, Quad } from './geom.ts';
import { guessQuads } from './find.ts';
import { readCells, type Reader } from './net.ts';

const pause = () => new Promise(r => setTimeout(r, 0));
const score = (net: Reader, px: Pixels, q: Quad, cells: number[]) =>
  readCells(net, px, q, 14, cells, true).reduce((s, t) => s + (t.pai === 'P' ? 0 : t.p), 0) / cells.length;   // bare table looks like 白

export async function locate(net: Reader, px: Pixels): Promise<Quad | null> {
  const first: { q: Quad; s: number }[] = [];
  for (const q of guessQuads(px)) { first.push({ q, s: score(net, px, q, [1, 4, 7, 10, 12]) }); await pause(); }
  first.sort((a, b) => b.s - a.s);
  let best: Quad | null = null, top = 0;
  for (const { q } of first.slice(0, 3).filter(f => f.s > first[0].s * 0.6)) {
    let cur = q;
    // Each end on its own: its outer cells tell whether the corner is right.
    for (const [cells, up, down] of [[[0, 1, 2, 4], 0, 3], [[13, 12, 11, 9], 1, 2]] as [number[], number, number][]) {
      let s = score(net, px, cur, cells);
      const tile = Math.hypot(cur[1][0] - cur[0][0], cur[1][1] - cur[0][1]) / 14;
      for (const step of [0.4, 0.2]) for (const [c, dx, dy] of [[down, 1, 0], [up, 1, 0], [up, 0, 0.6], [down, 0, 0.6]]) for (const sign of [1, -1]) {
        for (let k = 0; k < 2; k++) {
          const t = cur.map((p, i) => (i === c ? [p[0] + sign * dx * step * tile, p[1] + sign * dy * step * tile] : p)) as Quad;
          const v = score(net, px, t, cells);
          if (v <= s + 0.01) break;
          s = v; cur = t;
        }
        await pause();
      }
    }
    const all = score(net, px, cur, Array.from({ length: 14 }, (_, i) => i));
    if (all > top) { top = all; best = cur; }
    if (top > 0.6) break;
  }
  return top > 0.4 ? best : null;
}
