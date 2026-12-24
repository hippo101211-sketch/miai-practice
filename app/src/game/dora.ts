// How many dora of each kind a finished hand holds. The engine only says that there are some.
import { kindOf } from './tiles.ts';

const HONORS = [['E', 'S', 'W', 'N'], ['P', 'F', 'C']];
/** The tile an indicator points at. */
export function doraOf(marker: string): string {
  const k = kindOf(marker);
  for (const ring of HONORS) { const i = ring.indexOf(k); if (i >= 0) return ring[(i + 1) % ring.length]; }
  return `${(Number(k[0]) % 9) + 1}${k[1]}`;
}
const hits = (tiles: string[], markers: string[]) => markers.reduce((s, m) => s + tiles.filter(t => kindOf(t) === doraOf(m)).length, 0);

/** Counts by yaku number: 31 ドラ, 32 赤ドラ, 33 裏ドラ. `tiles` is the whole winning hand, calls and winning tile included. */
export const doraCounts = (tiles: string[], markers: string[], ura: string[]): Record<number, number> =>
  ({ 31: hits(tiles, markers), 32: tiles.filter(t => t.endsWith('r')).length, 33: hits(tiles, ura) });

/** The tile the last win was called on (a discard, or a tile added to a kan); null for a self-drawn win. */
export function ronTile(log: { type: string; actor?: unknown; target?: unknown; pai?: unknown; consumed?: unknown }[]): string | null {
  const at = log.map(e => e.type).lastIndexOf('hora');
  if (at < 0 || log[at].actor === log[at].target) return null;
  for (let i = at - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === 'dahai' || e.type === 'kakan') return e.pai as string;
    if (e.type === 'ankan') return (e.consumed as string[])[0];
  }
  return null;
}
