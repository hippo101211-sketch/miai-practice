import React from 'react';
import type { StepAnalysisResult } from '../ai/protocol.ts';
import { finalPoints, valuesOf, type Rule } from '../hint/value.ts';
import { scoresBySeat, type Setup } from './Situation.tsx';

const signed = (x: number, d = 0) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function ValuePanel({ result, seat, setup, rule, allLast }: { result: StepAnalysisResult; seat: number; setup: Setup; rule: Rule; allLast: boolean }) {
  const scores = scoresBySeat(setup);
  const rows = React.useMemo(
    () => valuesOf(result, { me: seat, oya: setup.kyoku - 1, scores, honba: setup.honba, kyotaku: setup.kyotaku, allLast }, rule).slice(0, 6),
    [result, rule, allLast],
  );
  if (!rows.length) return null;
  const bestHand = rows.reduce((a, b) => (b.hand > a.hand ? b : a));
  const bestTotal = rows.reduce((a, b) => (b.total > a.total ? b : a));
  const now = finalPoints(scores, rule);
  const same = bestHand === bestTotal;
  return (
    <div className="hint value">
      <div className="hint-head"><b>点数で比べると</b></div>
      <p className="hint-line">
        {same ? `局収支でもトータルでも「${bestHand.label}」が一番。`
          : `局収支なら「${bestHand.label}」、トータルなら「${bestTotal.label}」。`}
      </p>
      <table className="hint-table">
        <thead><tr><th>候補</th><th>Miai</th><th>局収支</th><th>トータル</th><th>1位/4位</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={i === 0 ? 'best' : ''}>
              <td>{r.label}</td>
              <td>{pct(r.p)}</td>
              <td className={r === bestHand ? 'top' : ''}>{signed(Math.round(r.hand / 100) * 100)}</td>
              <td className={r === bestTotal ? 'top' : ''}>{signed(r.total, 1)}</td>
              <td>{pct(r.rankP[0])}/{pct(r.rankP[3])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        今の順位は{now.rank[seat] + 1}位（このまま終われば {signed(now.pts[seat], 1)}）。
        局収支はこの局の点数の増減の期待値、トータルは{rule.start.toLocaleString()}点持ち{rule.back.toLocaleString()}点返し・ウマ{rule.uma.join('/')}での最終ポイントの期待値です。
        {allLast ? 'オーラスなので、トータルはこの局の結果でそのまま決まる最終順位で計算しています。'
          : 'オーラスではないので、トータルは「この局で終わった場合の順位」で出した目安です。残り局が多いほど当てになりません。'}
      </p>
      <p className="muted small">
        Miai の予測（和了・放銃・流局と、その点数の段階）から計算しています。誰から和了るか・誰がツモるかは予測に含まれないので均等に振り分け（放銃先だけは Miai の危険度で振り分け）、流局時のテンパイ料は入れていません。
        「Miai」の列は、ホームで選んだ打ち方（A/B/C）での Miai の選択率です。ここで選んだウマ・オカに合わせたものではないので、ルールが違うときは「トータル」の列も見てください。
      </p>
    </div>
  );
}
