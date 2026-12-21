import React from 'react';
import type { TableState } from '../game/table.ts';
import { WIND } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';
import { MeldView } from './Meld.tsx';

const NAMES = ['', '下家', '対面', '上家'];

export function Board({ s, size, open }: { s: TableState; size: number; open: string[][] | null }) {
  const tw = Math.floor(size / 19);
  const center = Math.floor(size * 0.36);
  return (
    <div className="board" style={{ width: size, height: size }}>
      {[0, 1, 2, 3].map(rel => {
        const seat = (s.seat + rel) % 4;
        const river = s.rivers[seat];
        const rows = [river.slice(0, 6), river.slice(6, 12), river.slice(12)];
        const melds = s.melds[seat];
        const count = s.handCounts[seat];
        const shown = open?.[seat];
        const hw = Math.floor(tw * 0.85);
        return (
          <div key={rel} className="layer" style={{ transform: `rotate(${-90 * rel}deg)` }}>
            <div className="river" style={{ top: size / 2 + center / 2 + 4, left: size / 2 - center / 2 }}>
              {rows.map((row, i) => (
                <div key={i} className="river-row">
                  {row.map((t, j) => (
                    <Tile key={j} pai={t.pai} w={tw} side={t.riichi} reach={t.riichi} giri={t.tsumogiri} called={t.called} mark={s.lastDiscard?.actor === seat && i * 6 + j === river.length - 1 && !t.called} />
                  ))}
                </div>
              ))}
            </div>
            {rel !== 0 && (
              <div className="edge">
                <span className="op-name" style={rel === 2 ? { transform: 'rotate(180deg)' } : undefined}>{NAMES[rel]}</span>
                <span className="op-hand">
                  {Array.from({ length: count }, (_, i) => (
                    <span key={i} className={count % 3 === 2 && i === count - 1 ? 'op-drawn' : undefined}><Tile pai={shown?.[i]} w={hw} back={!shown?.[i]} /></span>
                  ))}
                </span>
                <span className="op-melds">
                {melds.map((m, i) => (
                  <MeldView key={i} m={m} owner={seat} w={hw} />
                ))}
                </span>
              </div>
            )}
            <div className={`seat-info${s.turnActor === seat ? ' turn' : ''}`} style={{ top: size / 2 + center / 2 - 21, left: size / 2 - center / 2, width: center }}>
              <span className={`wind${seat === s.oya ? ' oya' : ''}`}>{WIND[(seat - s.oya + 4) % 4]}</span>
              <span className="score">{s.scores[seat].toLocaleString()}</span>
              {s.riichi[seat] && <span className="reach-tag"><span className="stick" />リーチ</span>}
            </div>
          </div>
        );
      })}
      <div className="center" style={{ width: center, height: center, left: size / 2 - center / 2, top: size / 2 - center / 2 }}>
        <div className="round">{WIND['ESWN'.indexOf(s.bakaze)]}{s.kyoku}局</div>
        <div className="sub">{s.honba}本場{s.kyotaku ? ` 供託${s.kyotaku}` : ''}</div>
        <div className="left">残り {s.left}</div>
        <div className="dora">{[0, 1, 2, 3, 4].map(i => <Tile key={i} pai={s.dora[i]} w={Math.floor(center / 9)} back={!s.dora[i]} />)}</div>
      </div>
    </div>
  );
}
