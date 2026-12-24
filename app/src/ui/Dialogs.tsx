import React from 'react';
import type { Reveal } from '../game/driver.ts';
import { doraCounts } from '../game/dora.ts';
import { YAKU, WIND, sortTiles } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';

export function RevealView({ r, seat, names, oya, onNext }: { r: Reveal; seat: number; names: string[]; oya: number; onNext: () => void }) {
  const rel = (s: number) => (s - seat + 4) % 4;
  const hora = r.events.filter(e => e.type === 'hora');
  const ryu = r.events.find(e => e.type === 'ryukyoku');
  const deltas = (hora.length ? hora.map(h => h.deltas as number[]) : ryu?.deltas ? [ryu.deltas as number[]] : []).reduce<number[]>((a, d) => a.map((v, i) => v + (d?.[i] ?? 0)), [0, 0, 0, 0]);
  return (
    <div className="overlay">
      <div className="card">
        {hora.map((h, k) => {
          const win = r.wins.find(w => w.seat === h.actor);
          const hand = r.hands[h.actor as number];
          const tsumo = h.actor === h.target;
          const ron = tsumo ? null : r.ron;
          const ura = (h.ura_markers as string[] | undefined) ?? [];
          // A kan can turn a new indicator in the same step as the win.
          const dora = [...r.dora, ...r.events.slice(0, r.events.indexOf(h)).filter(e => e.type === 'dora').map(e => e.dora_marker as string)];
          const n = doraCounts([...hand.hand, ...hand.melds.flat(), ...(ron ? [ron] : [])], dora, ura);
          return (
            <div key={k} className="win">
              <h3>{names[rel(h.actor as number)]} の{tsumo ? 'ツモ' : 'ロン'}和了{!tsumo ? `（放銃：${names[rel(h.target as number)]}）` : ''}</h3>
              <div className="win-hand">
                {sortTiles(hand.hand).map((t, i) => <Tile key={i} pai={t} w={20} />)}
                {ron && <span className="ron"><Tile pai={ron} w={20} /></span>}
                {hand.melds.map((m, i) => <span key={i} className="meld">{m.map((t, j) => <Tile key={j} pai={t} w={18} />)}</span>)}
              </div>
              {win && (
                <>
                  <div className="yaku">{[...win.yaku.filter(y => !n[y]), ...win.yaku.filter(y => n[y])].map((y, i) => <span key={i}>{YAKU[y] ?? `役${y}`}{n[y] ? n[y] : ''}</span>)}</div>
                  <div className="han">{win.yakuman ? '役満' : `${win.han}翻 ${win.fu}符`}</div>
                </>
              )}
              <div className="ura">
                <span>ドラ表示：{dora.map((t, i) => <Tile key={i} pai={t} w={18} />)}</span>
                {ura.length > 0 && <span>裏ドラ表示：{ura.map((t, i) => <Tile key={i} pai={t} w={18} />)}</span>}
              </div>
            </div>
          );
        })}
        {ryu && <h3>流局</h3>}
        <table className="deltas">
          <tbody>
            {[0, 1, 2, 3].map(s => (
              <tr key={s}><td>{WIND[(s - oya + 4) % 4]} {names[rel(s)]}</td><td className={deltas[s] > 0 ? 'plus' : deltas[s] < 0 ? 'minus' : ''}>{deltas[s] > 0 ? '+' : ''}{deltas[s].toLocaleString()}</td></tr>
            ))}
          </tbody>
        </table>
        <button className="primary" onClick={onNext}>次へ</button>
      </div>
    </div>
  );
}

export function GameEnd({ scores, seat, names, onAgain, onHome }: { scores: number[]; seat: number; names: string[]; onAgain: () => void; onHome: () => void }) {
  const order = [0, 1, 2, 3].sort((a, b) => scores[b] - scores[a] || a - b);
  const uma = [40, 10, -10, -20];
  return (
    <div className="overlay">
      <div className="card">
        <h3>終局</h3>
        <table className="deltas">
          <tbody>
            {order.map((s, i) => {
              const pt = (scores[s] - 30000) / 1000 + uma[i];
              return <tr key={s} className={s === seat ? 'me' : ''}><td>{i + 1}位 {names[(s - seat + 4) % 4]}</td><td>{scores[s].toLocaleString()}</td><td className={pt >= 0 ? 'plus' : 'minus'}>{pt >= 0 ? '+' : ''}{pt.toFixed(1)}</td></tr>;
            })}
          </tbody>
        </table>
        <p className="muted small">ポイントは天鳳式（30000点返し・ウマ10-20・オカは1位）。</p>
        <div className="row"><button className="primary" onClick={onAgain}>もう一局</button><button onClick={onHome}>トップへ</button></div>
      </div>
    </div>
  );
}
