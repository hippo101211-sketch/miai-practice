import React from 'react';
import { WIND } from '../game/tiles.ts';

export interface Setup { bakaze: string; kyoku: number; jikaze: number; honba: number; kyotaku: number; scores: number[] /* 自分・下家・対面・上家 */; east: boolean /* 東風戦 */ }

/** Our seat number for the setup: the dealer sits at kyoku − 1 and seat winds run from there. */
export const seatOf = (u: Setup) => (u.kyoku - 1 + u.jikaze) % 4;
/** Scores by seat number, from the player's own-first order. */
export const scoresBySeat = (u: Setup) => { const me = seatOf(u); return [0, 1, 2, 3].map(s => u.scores[(s - me + 4) % 4]); };

export const SETUP_KEY = 'mj-setup-v1';
const loadJson = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) ?? '{}') }; } catch { return d; } };

/** The score situation, kept between visits. */
export function useSituation(onChange: () => void) {
  const [setup, setSetupState] = React.useState<Setup>(() => loadJson(SETUP_KEY, { bakaze: 'E', kyoku: 1, jikaze: 1, honba: 0, kyotaku: 0, scores: [25000, 25000, 25000, 25000], east: false }));
  const setSetup = (p: Partial<Setup>) => { setSetupState(o => { const n = { ...o, ...p }; localStorage.setItem(SETUP_KEY, JSON.stringify(n)); return n; }); onChange(); };
  return { setup, setSetup };
}

export function SituationFields({ setup, setSetup }: ReturnType<typeof useSituation>) {
  return (
      <details className="nk-sit">
        <summary>点数状況 <span className="muted small">{setup.east ? '東風戦 ' : ''}{WIND['ESW'.indexOf(setup.bakaze)]}{setup.kyoku}局 {WIND[setup.jikaze]}家 {setup.scores[0].toLocaleString()}点</span></summary>
        <div className="nk-grid">
          <label>局
            <select value={`${setup.bakaze}${setup.kyoku}`} onChange={e => setSetup({ bakaze: e.target.value[0], kyoku: Number(e.target.value[1]) })}>
              {['E', 'S', 'W'].flatMap(b => [1, 2, 3, 4].map(k => <option key={`${b}${k}`} value={`${b}${k}`}>{WIND['ESW'.indexOf(b)]}{k}局</option>))}
            </select>
          </label>
          <label>自風
            <select value={setup.jikaze} onChange={e => setSetup({ jikaze: Number(e.target.value) })}>
              {WIND.map((w, i) => <option key={w} value={i}>{w}{i === 0 ? '（親）' : ''}</option>)}
            </select>
          </label>
          <label>対局
            <select value={setup.east ? 'east' : 'half'} onChange={e => setSetup({ east: e.target.value === 'east' })}>
              <option value="half">東南戦</option><option value="east">東風戦</option>
            </select>
          </label>
          <span />
          <label>本場<input type="number" min={0} max={20} value={setup.honba} onChange={e => setSetup({ honba: Math.max(0, Number(e.target.value) || 0) })} /></label>
          <label>供託<input type="number" min={0} max={20} value={setup.kyotaku} onChange={e => setSetup({ kyotaku: Math.max(0, Number(e.target.value) || 0) })} /></label>
          {['自分', '下家', '対面', '上家'].map((n, i) => (
            <label key={n}>{n}<input type="number" step={100} value={setup.scores[i]} onChange={e => setSetup({ scores: setup.scores.map((v, j) => (j === i ? Number(e.target.value) || 0 : v)) })} /></label>
          ))}
        </div>
        {(() => { const sum = setup.scores.reduce((a, b) => a + b, 0) + setup.kyotaku * 1000; const want = 100000; return sum !== want ? <p className="small nk-warn">合計が{sum.toLocaleString()}点です（{want.toLocaleString()}点になるはず）。このまま聞くこともできます。<button className="link" onClick={() => setSetup({ scores: setup.scores.map((v, i) => (i === 0 ? v + want - sum : v)) })}>自分の点で合わせる</button></p> : null; })()}
      </details>
  );
}
