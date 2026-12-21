import React from 'react';
import { clearStats, loadStats } from '../game/stats.ts';

export function StatsCard({ onClose }: { onClose: () => void }) {
  const [s, setS] = React.useState(loadStats);
  const rate = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');
  const avg = (n: number, d: number) => (d ? `${Math.round(n / d).toLocaleString()}点` : '—');
  const place = s.games ? (s.places.reduce((a, n, i) => a + n * (i + 1), 0) / s.games).toFixed(2) : '—';
  const rows: [string, string][] = [
    ['対局数', `${s.games}戦（${s.hands}局）`], ['平均順位', place],
    ['1位 / 2位 / 3位 / 4位', s.places.map(n => rate(n, s.games)).join(' / ')],
    ['和了率', rate(s.wins, s.hands)], ['平均の和了収支', avg(s.winPoints, s.wins)],
    ['放銃率', rate(s.dealIns, s.hands)], ['平均の放銃失点', avg(s.dealInPoints, s.dealIns)],
    ['リーチ率', rate(s.riichi, s.hands)], ['副露率', rate(s.calls, s.hands)],
  ];
  return (
    <div className="overlay">
      <div className="card">
        <h3>成績</h3>
        <table className="deltas"><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
        <p className="muted small">この端末のブラウザだけに保存しています。途中でやめた対局は、終わった局だけ数えます。</p>
        <div className="row">
          <button className="primary" onClick={onClose}>閉じる</button>
          <button onClick={() => { if (confirm('成績を全部消しますか？元に戻せません。')) { clearStats(); setS(loadStats()); } }}>記録を消す</button>
        </div>
      </div>
    </div>
  );
}
