// What-to-discard practice: the player sets up a hand, Miai picks the discard and the hint panel explains it.
import React from 'react';
import type { AiClient } from '../ai/client.ts';
import type { MjaiEvent, StepAnalysisResult } from '../ai/protocol.ts';
import { applyEvents, emptyTable } from '../game/table.ts';
import { unseen, KINDS } from '../game/count.ts';
import { kindOf, sortTiles, tileJa, WIND } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';
import { HintPanel } from './HintPanel.tsx';
import { ValuePanel } from './ValuePanel.tsx';
import { RULES, type Rule } from '../hint/value.ts';

const WINDS = ['E', 'S', 'W', 'N'];
const ROWS = [
  ...['m', 'p', 's'].map(x => ['1', '2', '3', '4', '5', '5r', '6', '7', '8', '9'].map(n => (n === '5r' ? `5${x}r` : `${n}${x}`))),
  ['E', 'S', 'W', 'N', 'P', 'F', 'C'],
];
const HONOR_Z = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];

/** "123m406p55z" style: 0 is a red five, z1–7 are 東南西北白發中. */
export function parseHand(text: string): string[] | null {
  const out: string[] = [];
  const s = text.replace(/\s+/g, '');
  const re = /(\d+)([mpsz])/gy;
  let m: RegExpExecArray | null, at = 0;
  while ((m = re.exec(s))) {
    at = re.lastIndex;
    for (const d of m[1]) {
      const n = Number(d);
      if (m[2] === 'z') { if (n < 1 || n > 7) return null; out.push(HONOR_Z[n - 1]); }
      else out.push(n === 0 ? `5${m[2]}r` : `${n}${m[2]}`);
    }
  }
  return at === s.length && out.length ? out : null;
}

const count = (ts: string[], k: string) => ts.filter(t => kindOf(t) === kindOf(k)).length;
function canAdd(all: string[], t: string) {
  if (count(all, t) >= 4) return false;
  return !(t.endsWith('r') && all.includes(t));
}

function randomDeal(): { hand: string[]; dora: string } {
  const wall: string[] = [];
  for (const k of KINDS) for (let i = 0; i < 4; i++) wall.push(i === 0 && k[0] === '5' && k.length === 2 ? `${k}r` : k);
  for (let i = wall.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [wall[i], wall[j]] = [wall[j], wall[i]]; }
  return { hand: wall.slice(0, 14), dora: wall[14] };
}

/** One quiet discard for each player who draws before us, so the hand starts at our first draw. */
function fillerDiscards(n: number, used: string[], avoid: string[]): string[] {
  const pool = ['N', 'W', 'S', '9m', '9p', '9s', '1m', '1p', '1s', 'E'].filter(k => !avoid.includes(k));
  const out: string[] = [];
  for (const k of pool) { if (out.length === n) break; if (count([...used, ...out], k) < 4) out.push(k); }
  return out;
}

export interface Setup { bakaze: string; kyoku: number; jikaze: number; honba: number; kyotaku: number; scores: number[] /* 自分・下家・対面・上家 */ }

/** Our seat number for the setup: the dealer sits at kyoku − 1 and seat winds run from there. */
export const seatOf = (u: Setup) => (u.kyoku - 1 + u.jikaze) % 4;
/** Scores by seat number, from the player's own-first order. */
export const scoresBySeat = (u: Setup) => { const me = seatOf(u); return [0, 1, 2, 3].map(s => u.scores[(s - me + 4) % 4]); };

export function buildEvents(hand: string[], drawn: string, dora: string, u: Setup): MjaiEvent[] {
  const oya = u.kyoku - 1, me = seatOf(u);
  const hidden = Array(13).fill('?');
  const ev: MjaiEvent[] = [{
    type: 'start_kyoku', bakaze: u.bakaze, kyoku: u.kyoku, honba: u.honba, kyotaku: u.kyotaku, oya, dora_marker: dora,
    scores: scoresBySeat(u), tehais: [0, 1, 2, 3].map(s => (s === me ? [...hand] : hidden)),
  }];
  // Everyone from the dealer up to us draws and discards once first.
  const fill = fillerDiscards(u.jikaze, [...hand, drawn, dora], [u.bakaze, WINDS[u.jikaze], kindOf(dora)]);
  for (let i = 0; i < u.jikaze; i++) {
    const actor = (oya + i) % 4;
    ev.push({ type: 'tsumo', actor, pai: '?' }, { type: 'dahai', actor, pai: fill[i], tsumogiri: true });
  }
  ev.push({ type: 'tsumo', actor: me, pai: drawn });
  return ev;
}

const RULE_KEY = 'mj-rule-v1';
const SETUP_KEY = 'mj-setup-v1';
interface RuleChoice { preset: number; custom: Rule; length: 'half' | 'east' }
const defaultCustom: Rule = { name: '自分で設定', start: 25000, back: 30000, uma: [20, 10, -10, -20] };
const loadJson = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) ?? '{}') }; } catch { return d; } };

export function Nanikiru({ ai, bot, onHome }: { ai: AiClient; bot: string; onHome: () => void }) {
  const [tiles, setTiles] = React.useState<string[]>([]);
  const [dora, setDora] = React.useState<string | null>(null);
  const [pickDora, setPickDora] = React.useState(false);
  const [setup, setSetupState] = React.useState<Setup>(() => loadJson(SETUP_KEY, { bakaze: 'E', kyoku: 1, jikaze: 1, honba: 0, kyotaku: 0, scores: [25000, 25000, 25000, 25000] }));
  const [rc, setRcState] = React.useState<RuleChoice>(() => loadJson(RULE_KEY, { preset: 2, custom: defaultCustom, length: 'half' as const }));
  const setSetup = (p: Partial<Setup>) => { setSetupState(o => { const n = { ...o, ...p }; localStorage.setItem(SETUP_KEY, JSON.stringify(n)); return n; }); clearResult(); };
  const setRc = (p: Partial<RuleChoice>) => setRcState(o => { const n = { ...o, ...p }; localStorage.setItem(RULE_KEY, JSON.stringify(n)); return n; });
  const rule = rc.preset < RULES.length ? RULES[rc.preset] : rc.custom;
  const [text, setText] = React.useState('');
  const [textErr, setTextErr] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<StepAnalysisResult | null | 'loading'>(null);
  const [asked, setAsked] = React.useState<{ events: MjaiEvent[]; hand: string[]; seat: number; setup: Setup } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const width = Math.min(document.documentElement.clientWidth, 560);

  const all = dora ? [...tiles, dora] : tiles;
  const clearResult = () => { setResult(null); setAsked(null); setError(null); };
  const tap = (t: string) => {
    if (pickDora) { if (dora === t || canAdd(tiles, t)) { setDora(t); setPickDora(false); clearResult(); } return; }
    if (tiles.length >= 14 || !canAdd(all, t)) return;
    const next = [...tiles, t];
    setTiles(next); clearResult();
    // The fourteenth tile is the draw; the dora indicator comes next.
    if (next.length === 14 && !dora) setPickDora(true);
  };
  const undoOne = () => { if (tiles.length) { setTiles(tiles.slice(0, -1)); clearResult(); } };
  const remove = (i: number) => { setTiles(tiles.filter((_, j) => j !== i)); clearResult(); };
  const loadText = () => {
    const h = parseHand(text);
    if (!h || h.length !== 14) { setTextErr('14枚ちょうどを「123m456p789s1122z」の形で入れてください（0＝赤5、z＝東南西北白發中）。'); return; }
    const ok = h.every((t, i) => canAdd(h.slice(0, i), t));
    if (!ok) { setTextErr('同じ牌が5枚以上（赤5は1枚まで）になっています。'); return; }
    setTextErr(null); setTiles(h); if (dora && !canAdd(h, dora)) setDora(null); clearResult();
  };
  const random = () => { const d = randomDeal(); setTiles(d.hand); setDora(d.dora); setTextErr(null); clearResult(); };

  const ask = async () => {
    if (tiles.length !== 14 || !dora) return;
    const hand = sortTiles(tiles.slice(0, 13)), drawn = tiles[13];
    const events = buildEvents(hand, drawn, dora, setup);
    const seat = seatOf(setup);
    setAsked({ events, hand: sortTiles(tiles), seat, setup }); setResult('loading'); setError(null);
    try {
      await ai.open('nanikiru', seat, bot);
      setResult(await ai.feed('nanikiru', events, true));
    } catch (e) { setResult(null); setError(String((e as Error)?.message ?? e)); }
  };

  const table = React.useMemo(() => (asked ? applyEvents(emptyTable(asked.seat), asked.events) : null), [asked]);
  const left = React.useMemo(() => (table ? unseen(table) : {}), [table]);
  const best = result && result !== 'loading' ? result.top_k[0]?.mjai : null;
  const bestPai = best && (best.type === 'dahai' || best.type === 'reach_dahai') ? (best.pai as string) : null;
  const pw = Math.floor((width - 30) / 10.9);
  const hw = Math.floor((width - 24) / 15);
  const shown = tiles.length === 14 ? [...sortTiles(tiles.slice(0, 13)), tiles[13]] : sortTiles(tiles);
  const indexOf = (t: string, nth: number) => { let c = -1; return tiles.findIndex((x, j) => !(tiles.length === 14 && j === 13) && x === t && ++c === nth); };

  return (
    <div className="game nanikiru" style={{ width }}>
      <div className="topbar">
        <button className="link" onClick={onHome}>← トップへ</button>
        <span className="muted small">Miai Mahjong by nanomena</span>
      </div>
      <h2 className="nk-title">何切る</h2>
      <p className="muted small nk-lead">手牌14枚とドラ表示牌を入れると、Miai が何を切るかと、その理由を出します。</p>

      <div className="nk-hand">
        {shown.map((t, i) => {
          const nth = shown.slice(0, i).filter(x => x === t).length;
          const isDrawn = tiles.length === 14 && i === 13;
          return <React.Fragment key={`${i}${t}`}>
            {isDrawn && <span className="gap" />}
            <Tile pai={t} w={hw} lift={bestPai !== null && bestPai === t && (isDrawn ? best?.tsumogiri !== false : true)} onClick={() => remove(isDrawn ? 13 : indexOf(t, nth))} />
          </React.Fragment>;
        })}
        {tiles.length < 14 && Array.from({ length: 14 - tiles.length }, (_, i) => <span key={`e${i}`} className="nk-slot" style={{ width: hw, height: Math.round(hw * 1.36) }} />)}
      </div>
      <p className="nk-step">
        {tiles.length < 14 ? <>① 下の牌をタップして手牌を入れる（あと<b>{14 - tiles.length}</b>枚・最後の1枚がツモ）</>
          : !dora || pickDora ? <>② ドラ表示牌をタップ</>
          : <>③「Miai に聞く」を押す</>}
      </p>

      <div className="nk-opts">
        <button className={`nk-dora${pickDora ? ' on' : ''}`} onClick={() => setPickDora(v => !v)}>
          ドラ表示 {dora ? <Tile pai={dora} w={18} /> : <span className="muted">未選択</span>}
        </button>
        <span className="muted small">手牌の牌をタップすると外せます</span>
      </div>

      <div className={`nk-palette${pickDora ? ' dora' : ''}`}>
        {ROWS.map((row, r) => (
          <div key={r} className="nk-row">
            {row.map(t => {
              const rest = t.endsWith('r') ? (all.includes(t) ? 0 : Math.min(1, 4 - count(all, t))) : 4 - count(all, t);
              const off = !pickDora && (tiles.length >= 14 || !canAdd(all, t));
              return (
                <button key={t} type="button" className="nk-cell" disabled={off} onClick={() => tap(t)}>
                  <Tile pai={t} w={pw} />
                  <small>×{Math.max(0, rest)}</small>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="nk-buttons">
        <button onClick={undoOne} disabled={!tiles.length}>1枚戻す</button>
        <button onClick={() => { setTiles([]); setDora(null); clearResult(); }}>全部消す</button>
        <button onClick={random}>ランダム</button>
      </div>
      <div className="nk-buttons">
        <button className="primary big" disabled={tiles.length !== 14 || !dora || result === 'loading'} onClick={ask}>Miai に聞く</button>
      </div>
      {error && <p className="error small">Miai に聞けませんでした：{error}</p>}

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
            <select value={rc.length} onChange={e => { setRc({ length: e.target.value as 'half' | 'east' }); clearResult(); }}>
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

      <details className="nk-sit">
        <summary>文字で入力（キーボード向け）</summary>
        <div className="nk-text">
          <input value={text} onChange={e => setText(e.target.value)} placeholder="例：123m406p789s1122z" inputMode="text" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <button onClick={loadText}>反映</button>
        </div>
        <p className="muted small">0＝赤5、z の 1〜7＝東南西北白發中。</p>
        {textErr && <p className="error small">{textErr}</p>}
      </details>

      {asked && result !== null && <HintPanel left={left} result={result} events={asked.events} seat={asked.seat} hand={asked.hand} onClose={clearResult} />}
      {asked && result && result !== 'loading' && (
        <ValuePanel result={result} seat={asked.seat} setup={asked.setup} rule={rule} allLast={asked.setup.bakaze === (rc.length === 'half' ? 'S' : 'E') && asked.setup.kyoku === 4} />
      )}
      {asked && result && result !== 'loading' && (
        <p className="muted small nk-note">
          {tileJa(dora ?? '')}表示・{asked.setup.bakaze === 'E' ? '東' : '南'}{asked.setup.kyoku}局・{WIND[asked.setup.jikaze]}家・1巡目として聞いています。
          {asked.setup.jikaze > 0 ? `先に引く${asked.setup.jikaze}人は、それぞれ字牌か老頭牌を1枚ツモ切りした扱いです。` : ''}
        </p>
      )}
    </div>
  );
}
