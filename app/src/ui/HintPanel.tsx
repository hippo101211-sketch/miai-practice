import React from 'react';
import type { StepAnalysisResult } from '../ai/protocol.ts';
import { nameOfIndex, shantenText, type Explanation } from '../hint/explain.ts';
import { Tile } from './Tile.tsx';

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const risk = (x: number | null) => (x === null ? '—' : x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);

export function HintPanel({ result, ex, left, onClose }: { left: Record<string, number>; result: StepAnalysisResult | null | 'loading'; ex: Explanation | null; onClose: () => void }) {
  if (result === 'loading') return <div className="hint"><div className="hint-head"><b>Miai の考え</b><button onClick={onClose}>×</button></div><p className="muted">Miai が考えています…</p></div>;
  if (!ex) return null;
  const lines = [ex.pick, ...ex.others];
  const lv = ex.pick.leave;
  const accept = lv ? (lv.shanten === 0 ? lv.waitKinds : lv.ukeireKinds).map(nameOfIndex) : [];
  return (
    <div className="hint">
      <div className="hint-head"><b>Miai のおすすめ：{ex.pick.label}</b><button onClick={onClose}>×</button></div>
      <div className="hint-stance"><span className="badge">{ex.stance}</span> {ex.closeness}</div>
      <table className="hint-table">
        <thead><tr><th>候補</th><th>選択率</th><th>和了率<small>（満貫+）</small></th><th>放銃率</th><th>手</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className={i === 0 ? 'best' : ''}>
              <td>{l.label}</td>
              <td><span className="pv">{pct(l.p)}</span><span className="bar" style={{ width: Math.max(2, l.p * 36) }} /></td>
              <td>{pct(l.win)}{l.mangan !== null ? <small className="mg">（{pct(l.mangan)}）</small> : null}</td>
              <td>{risk(l.dealIn)}</td>
              <td>{shantenText(l.shanten)}{l.ukeire !== null && l.shanten !== null && l.shanten >= 0 ? ` ${l.ukeire}枚` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="hint-now">{ex.now} ／ {ex.context}</div>
      {lv && accept.length > 0 && (
        <div className="accept"><b>{lv.shanten === 0 ? '待ち' : '有効牌'} {lv.ukeire}枚</b>{accept.map(k => <span key={k} className="cnt"><Tile pai={k} w={18} />{left[k]}</span>)}</div>
      )}
      <h4>なぜこの手？</h4>
      <ul className="hint-reasons">
        {ex.reasons.map((r, i) => <li key={i}><span className={`topic t-${r.topic}`}>{r.topic}</span>{r.text}</li>)}
      </ul>
      {ex.theory.length > 0 && (
        <details className="hint-theory">
          <summary>麻雀理論ではこう考える（{ex.theory.length}）</summary>
          <ul>{ex.theory.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </details>
      )}
      <p className="muted small">数値は Miai（Miai Mahjong by nanomena）の予測。理由の文章はこのアプリの規則で作っています。</p>
    </div>
  );
}

/** Miai's top moves in one line, right above the hand. A tap goes to the full explanation. */
export function HintBar({ result, ex }: { result: StepAnalysisResult | null | 'loading'; ex: Explanation | null }) {
  if (!ex) return <div className="hint-bar"><span className="muted">{result === 'loading' ? 'Miai が考えています…' : ''}</span></div>;
  return (
    <button className="hint-bar on" onClick={() => document.querySelector('.hint')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
      <span className="hb-best">{ex.pick.label} {pct(ex.pick.p)}</span>
      {ex.others.filter(o => o.p >= 0.01).slice(0, 2).map((o, i) => <span key={i} className="hb-alt">{o.label} {pct(o.p)}</span>)}
      <span className="hb-more">理由▼</span>
    </button>
  );
}
