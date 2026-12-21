import React from 'react';
import { Tile } from './Tile.tsx';

const ROWS = [
  [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `${n}m`), [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `${n}p`),
  [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `${n}s`), ['E', 'S', 'W', 'N', 'P', 'F', 'C'],
];

/** How many copies of each tile are still out of sight. */
export function TileCounter({ left, width }: { left: Record<string, number>; width: number }) {
  const w = Math.min(26, Math.floor((width - 40) / 9 - 14));
  return (
    <div className="counter">
      <div className="counter-h">見えていない牌の枚数<span className="muted small">（相手の手牌と山に残っている分）</span></div>
      {ROWS.map((row, i) => (
        <div key={i} className="counter-row">
          {row.map(k => <span key={k} className={`cnt c${left[k]}`}><Tile pai={k} w={w} />{left[k]}</span>)}
        </div>
      ))}
    </div>
  );
}
