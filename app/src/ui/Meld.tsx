import React from 'react';
import type { Meld } from '../game/table.ts';
import { sortTiles } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';

/** A meld as it lies on the table: the called tile turned sideways on the side of the seat it came from
 * (left for 上家, middle for 対面, right for 下家). An added kan tile lies next to the called one. */
export function MeldView({ m, owner, w }: { m: Meld; owner: number; w: number }) {
  if (m.type === 'ankan') {
    return <span className="meld">{m.tiles.map((t, j) => <Tile key={j} pai={t} w={w} back={j === 0 || j === 3} />)}</span>;
  }
  const rel = (m.from - owner + 4) % 4;
  const called = m.called ?? m.tiles[m.tiles.length - 1];
  const rest = [...m.tiles];
  rest.splice(rest.indexOf(called), 1);
  let added: string | null = null;
  if (m.type === 'kakan') added = rest.pop() ?? null;
  const others = sortTiles(rest);
  const pos = rel === 3 ? 0 : rel === 2 ? 1 : others.length;
  const items: { pai: string; side: boolean }[] = others.map(pai => ({ pai, side: false }));
  const turned = [{ pai: called, side: true }, ...(added ? [{ pai: added, side: true }] : [])];
  items.splice(pos, 0, ...turned);
  return <span className="meld">{items.map((t, j) => <Tile key={j} pai={t.pai} w={w} side={t.side} />)}</span>;
}
