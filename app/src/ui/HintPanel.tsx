import React from 'react';
import type { StepAnalysisResult } from '../ai/protocol.ts';
import { explain, shantenText, type MjaiEvent } from '../hint/explain.ts';

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const risk = (x: number | null) => (x === null ? '—' : x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);

export function HintPanel({ result, events, seat, hand, onClose }: { result: StepAnalysisResult | null | 'loading'; events: MjaiEvent[]; seat: number; hand: string[]; onClose: () => void }) {
  if (result === 'loading') return <div className="hint"><div className="hint-head"><b>Miai の考え</b><button onClick={onClose}>×</button></div><p className="muted">Miai が考えています…</p></div>;
  if (!result || !result.top_k.length) return null;
  const ex = explain(result, events, seat, hand);
  if (!ex) return null;
  const lines = [ex.pick, ...ex.others];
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
