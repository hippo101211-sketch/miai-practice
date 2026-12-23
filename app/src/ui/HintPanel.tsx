import React from 'react';
import type { StepAnalysisResult } from '../ai/protocol.ts';
import { explain, nameOfIndex, shantenText, type MjaiEvent } from '../hint/explain.ts';
import { Tile } from './Tile.tsx';

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const risk = (x: number | null) => (x === null ? '—' : x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);

export function HintPanel({ result, events, seat, hand, left, onClose }: { left: Record<string, number>; result: StepAnalysisResult | null | 'loading'; events: MjaiEvent[]; seat: number; hand: string[]; onClose: () => void }) {
  // Reading the hand takes real work: once per decision, not per render.
  const ex = React.useMemo(() => (result && result !== 'loading' && result.top_k.length ? explain(result, events, seat, hand) : null), [result]);
  // Which candidate's accepted tiles are shown: Miai's pick unless the player taps another row.
  const [sel, setSel] = React.useState(0);
  React.useEffect(() => setSel(0), [result]);
  if (result === 'loading') return <div className="hint"><div className="hint-head"><b>Miai の考え</b><button onClick={onClose}>×</button></div><p className="muted">Miai が考えています…</p></div>;
  if (!result || !result.top_k.length) return null;
  if (!ex) return null;
  const lines = [ex.pick, ...ex.others];
  const shown = lines[sel] ?? ex.pick;
  const lv = shown.leave;
  const accept = lv ? (lv.shanten === 0 ? lv.waitKinds : lv.ukeireKinds).map(nameOfIndex) : [];
  return (
    <div className="hint">
      <div className="hint-head"><b>Miai のおすすめ：{ex.pick.label}</b><button onClick={onClose}>×</button></div>
      <div className="hint-stance"><span className="badge">{ex.stance}</span> {ex.closeness}</div>
      <table className="hint-table">
        <thead><tr><th>候補</th><th>選択率</th><th>和了率<small>（満貫+）</small></th><th>放銃率</th><th>手</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className={[i === 0 ? 'best' : '', i === sel ? 'sel' : '', lines.length > 1 ? 'tap' : ''].join(' ')} onClick={() => setSel(i)}>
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
      {lines.length > 1 && <p className="muted small hint-tip">表の行をタップすると、その候補の受け入れを表示します。</p>}
      {lv && accept.length === 0 && sel !== 0 && <div className="accept"><span className="accept-of">{shown.label}：</span>受け入れなし</div>}
      {lv && accept.length > 0 && (
        <div className="accept"><span className="accept-of">{sel === 0 ? 'おすすめ' : shown.label}：</span><b>{lv.shanten === 0 ? '待ち' : '有効牌'} {lv.ukeire}枚</b>{accept.map(k => <span key={k} className="cnt"><Tile pai={k} w={18} />{left[k]}</span>)}</div>
      )}
      <h4>なぜこの手？</h4>
      <p className="hint-line">{ex.headline}</p>
      <ul className="hint-reasons">
        {ex.reasons.map((r, i) => <li key={i}><span className={`topic t-${r.topic}`}>{r.topic}</span>{r.text}</li>)}
      </ul>
      <p className="muted small">和了率・打点・放銃率は Miai（Miai Mahjong by nanomena）の予測値。Miai は理由を言葉では出さないので、文章はその数値と手牌の分析からこのアプリが組み立てています。</p>
    </div>
  );
}
