import React from 'react';
import { RULES, type Rule } from '../hint/value.ts';
import { WIND } from '../game/tiles.ts';

export interface Setup { bakaze: string; kyoku: number; jikaze: number; honba: number; kyotaku: number; scores: number[] /* 自分・下家・対面・上家 */ }

/** Our seat number for the setup: the dealer sits at kyoku − 1 and seat winds run from there. */
export const seatOf = (u: Setup) => (u.kyoku - 1 + u.jikaze) % 4;
/** Scores by seat number, from the player's own-first order. */
export const scoresBySeat = (u: Setup) => { const me = seatOf(u); return [0, 1, 2, 3].map(s => u.scores[(s - me + 4) % 4]); };

const RULE_KEY = 'mj-rule-v1';
const SETUP_KEY = 'mj-setup-v1';
export interface RuleChoice { preset: number; custom: Rule; length: 'half' | 'east' }
const defaultCustom: Rule = { name: '自分で設定', start: 25000, back: 30000, uma: [20, 10, -10, -20] };
const loadJson = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) ?? '{}') }; } catch { return d; } };

/** The score situation and the rule, kept between visits. */
export function useSituation(onChange: () => void) {
  const [setup, setSetupState] = React.useState<Setup>(() => loadJson(SETUP_KEY, { bakaze: 'E', kyoku: 1, jikaze: 1, honba: 0, kyotaku: 0, scores: [25000, 25000, 25000, 25000] }));
  const [rc, setRcState] = React.useState<RuleChoice>(() => loadJson(RULE_KEY, { preset: 2, custom: defaultCustom, length: 'half' as const }));
  const setSetup = (p: Partial<Setup>) => { setSetupState(o => { const n = { ...o, ...p }; localStorage.setItem(SETUP_KEY, JSON.stringify(n)); return n; }); onChange(); };
  const setRc = (p: Partial<RuleChoice>) => { setRcState(o => { const n = { ...o, ...p }; localStorage.setItem(RULE_KEY, JSON.stringify(n)); return n; }); onChange(); };
  const rule = rc.preset < RULES.length ? RULES[rc.preset] : rc.custom;
  return { setup, setSetup, rc, setRc, rule };
}

export function SituationFields({ setup, setSetup, rc, setRc, rule }: ReturnType<typeof useSituation>) {
  return (
      <details className="nk-sit">
        <summary>点数状況・ルール <span className="muted small">{setup.bakaze === 'E' ? '東' : '南'}{setup.kyoku}局 {WIND[setup.jikaze]}家 {setup.scores[0].toLocaleString()}点</span></summary>
        <div className="nk-grid">
          <label>局
            <select value={`${setup.bakaze}${setup.kyoku}`} onChange={e => setSetup({ bakaze: e.target.value[0], kyoku: Number(e.target.value[1]) })}>
              {['E', 'S'].flatMap(b => [1, 2, 3, 4].map(k => <option key={`${b}${k}`} value={`${b}${k}`}>{b === 'E' ? '東' : '南'}{k}局</option>))}
            </select>
          </label>
          <label>自風
            <select value={setup.jikaze} onChange={e => setSetup({ jikaze: Number(e.target.value) })}>
              {WIND.map((w, i) => <option key={w} value={i}>{w}{i === 0 ? '（親）' : ''}</option>)}
            </select>
          </label>
          <label>本場<input type="number" min={0} max={20} value={setup.honba} onChange={e => setSetup({ honba: Math.max(0, Number(e.target.value) || 0) })} /></label>
          <label>供託<input type="number" min={0} max={20} value={setup.kyotaku} onChange={e => setSetup({ kyotaku: Math.max(0, Number(e.target.value) || 0) })} /></label>
          {['自分', '下家', '対面', '上家'].map((n, i) => (
            <label key={n}>{n}<input type="number" step={100} value={setup.scores[i]} onChange={e => setSetup({ scores: setup.scores.map((v, j) => (j === i ? Number(e.target.value) || 0 : v)) })} /></label>
          ))}
        </div>
        {(() => { const sum = setup.scores.reduce((a, b) => a + b, 0) + setup.kyotaku * 1000; const want = rule.start * 4; return sum !== want ? <p className="small nk-warn">合計が{sum.toLocaleString()}点です（{want.toLocaleString()}点になるはず）。このまま聞くこともできます。</p> : null; })()}
        <div className="nk-grid">
          <label className="wide">ルール
            <select value={rc.preset} onChange={e => setRc({ preset: Number(e.target.value) })}>
              {RULES.map((r, i) => <option key={i} value={i}>{r.name}</option>)}
              <option value={RULES.length}>自分で設定</option>
            </select>
          </label>
          <label className="wide">対局
            <select value={rc.length} onChange={e => setRc({ length: e.target.value as 'half' | 'east' })}>
              <option value="half">半荘（南4局がオーラス）</option><option value="east">東風（東4局がオーラス）</option>
            </select>
          </label>
          {rc.preset >= RULES.length && <>
            <label>持ち点<input type="number" step={1000} value={rc.custom.start} onChange={e => setRc({ custom: { ...rc.custom, start: Number(e.target.value) || 0 } })} /></label>
            <label>返し<input type="number" step={1000} value={rc.custom.back} onChange={e => setRc({ custom: { ...rc.custom, back: Number(e.target.value) || 0 } })} /></label>
            {['1位', '2位', '3位', '4位'].map((n, i) => (
              <label key={n}>ウマ{n}<input type="number" step={5} value={rc.custom.uma[i]} onChange={e => setRc({ custom: { ...rc.custom, uma: rc.custom.uma.map((v, j) => (j === i ? Number(e.target.value) || 0 : v)) as Rule['uma'] } })} /></label>
            ))}
          </>}
        </div>
      </details>
  );
}
