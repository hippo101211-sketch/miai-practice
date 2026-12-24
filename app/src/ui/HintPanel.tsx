import React from 'react';
import type { AiClient } from '../ai/client.ts';
import { ALL } from '../ai/client.ts';
import type { Answer } from '../ai/protocol.ts';
import { explain, firstChoice, nameOfIndex, shantenText, STYLES, type MjaiEvent } from '../hint/explain.ts';
import { tileJa } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const risk = (x: number | null) => (x === null ? '—' : x < 0.0005 ? '0%' : x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);
const signed = (x: number) => `${x >= 0.05 ? '+' : x <= -0.05 ? '−' : ''}${Math.abs(x).toFixed(1)}`;
const placesOf = (bot: string) => STYLES[bot].places.map(x => (x > 0 ? `+${x}` : x < 0 ? `−${-x}` : '0')).join(' / ');

/** Whose words these are: every block of the panel opens with one of these. */
function Source({ kind, note }: { kind: 'miai' | 'count' | 'app'; note: string }) {
  return <div className={`src ${kind}`}><b>{{ miai: 'Miai の数字', count: '牌の枚数', app: 'アプリの解説' }[kind]}</b><small>{note}</small></div>;
}

/** The same position asked of all three styles. */
function Compare({ ai, bot, result, seat, events, east }: { ai: AiClient; bot: string; result: Answer; seat: number; events: MjaiEvent[]; east: boolean }) {
  const [rows, setRows] = React.useState<Record<string, ReturnType<typeof firstChoice>> | null>(null);
  const [error, setError] = React.useState(false);
  const live = React.useRef(true);
  React.useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const now = React.useRef(events);
  now.current = events;
  React.useEffect(() => { setRows(null); }, [events]);
  const run = async () => {
    setRows({ [bot]: firstChoice(result, bot) }); setError(false);
    try {
      await Promise.all(Object.keys(STYLES).filter(b => b !== bot).map(async b => {
        await ai.open(`compare${b}`, seat, b, east, ALL);
        const r = await ai.ask(`compare${b}`, events, () => {});
        if (live.current && now.current === events) setRows(o => ({ ...o, [b]: firstChoice(r, b) }));
      }));
    } catch { if (live.current) { setRows(null); setError(true); } }
  };
  if (!rows) return <p className="hint-more"><button className="cmp" onClick={run}>トップ狙い・バランス・ラス回避で比べる</button>{error && ' 比べられませんでした。'}</p>;
  return (
    <>
      <table className="hint-table">
        <thead><tr><th>打ち方</th><th>一番の手</th><th>選択率</th><th>見込み</th></tr></thead>
        <tbody>{Object.keys(STYLES).map(b => { const r = rows[b]; return <tr key={b} className={b === bot ? 'best' : ''}><td>{b}：{STYLES[b].name}</td><td>{r?.label ?? '…'}</td><td>{pct(r?.p ?? null)}</td><td>{r?.pt == null ? '—' : signed(r.pt)}</td></tr>; })}</tbody>
      </table>
      <p className="muted small">見込みは打ち方ごとに順位点が違うので、上下で比べられません（{Object.keys(STYLES).map(b => `${b} ${placesOf(b)}`).join('、')}）。</p>
    </>
  );
}

export function HintPanel({ result, events, seat, hand, left, bot, east, ai, done, onClose }: { /** How far a long position has been read, 0–1. */ done?: number; left: Record<string, number>; result: Answer | null | 'loading'; events: MjaiEvent[]; seat: number; hand: string[]; bot: string; east: boolean; /** Given where the other styles can be asked too. */ ai?: AiClient; onClose: () => void }) {
  // Reading the hand takes real work: once per decision, not per render.
  const ex = React.useMemo(() => (result && result !== 'loading' && result.top_k.length ? explain(result, events, seat, hand, bot, east) : null), [result]);
  // Which candidate's accepted tiles are shown: Miai's pick unless the player taps another row.
  const [sel, setSel] = React.useState(0);
  React.useEffect(() => setSel(0), [result]);
  if (result === 'loading') return <div className="hint"><div className="hint-head"><b>Miai の考え</b><button onClick={onClose}>×</button></div><p className="muted">Miai が考えています…{done ? ` ${Math.round(done * 100)}%` : ''}</p></div>;
  if (!result || !result.top_k.length) return null;
  if (!ex) return null;
  const lines = [ex.pick, ...ex.others];
  const shown = lines[sel] ?? ex.pick;
  const lv = shown.leave;
  const accept = lv ? (lv.shanten === 0 ? lv.waitKinds : lv.ukeireKinds).map(nameOfIndex) : [];
  const follow = result.follow;
  return (
    <div className="hint">
      <div className="hint-head"><b>Miai のおすすめ：{ex.pick.label}</b><button onClick={onClose}>×</button></div>
      {follow && <p className="hint-follow">鳴いた後に切る牌：<b>{tileJa(follow.pai)}</b>（{pct(follow.prob)}）</p>}
      <Source kind="miai" note="AI がそのまま出した予測" />
      <table className="hint-table main">
        <thead><tr><th>候補</th><th>選択率</th><th>見込み</th><th>和了率<small>（満貫+）</small></th><th>放銃率</th><th className="cnt-col">手</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className={[i === 0 ? 'best' : '', i === sel ? 'sel' : '', lines.length > 1 ? 'tap' : ''].join(' ')} onClick={() => setSel(i)}>
              <td>{l.label.replace(' 切り', '').replace('（スルー）', '').replace('（', ' ').replace('）', '')}</td>
              <td><span className="pv">{pct(l.p)}</span><span className="bar" style={{ width: Math.max(2, l.p * 16) }} /></td>
              <td>{l.pt === null ? '—' : i === 0 ? signed(l.pt) : `▲${Math.abs(l.worth ?? 0).toFixed(1)}`}</td>
              <td>{pct(l.win)}{l.mangan !== null ? <small className="mg">（{pct(l.mangan)}）</small> : null}</td>
              <td>{risk(l.dealIn)}</td>
              <td className="cnt-col">{shantenText(l.shanten)}{l.ukeire !== null && l.shanten !== null && l.shanten >= 0 ? ` ${l.ukeire}枚` : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Source kind="count" note="アプリが見えている牌から数えた枚数" />
      <div className="accept">
        <span className="accept-of">{sel === 0 ? 'おすすめ' : shown.label}：</span>
        <b>{shantenText(shown.shanten)}{lv ? `・${lv.shanten === 0 ? '待ち' : '有効牌'} ${lv.ukeire}枚` : ''}</b>
        {accept.map(k => <span key={k} className="cnt"><Tile pai={k} w={18} />{left[k]}</span>)}
      </div>
      {lines.length > 1 && <p className="muted small hint-tip">表の行をタップすると、その候補の牌の種類に変わります。</p>}
      <details className="hint-more">
        <summary>Miai の数字をもっと見る</summary>
        <Source kind="miai" note="AI がそのまま出した予測" />
        {ex.pick.ends && <>
          <h4>この局の終わり方</h4>
          <table className="hint-table ends">
            <thead><tr><th>候補</th><th>自分の和了<small>（リーチ/ダマ/鳴き）</small></th><th>放銃</th><th>ツモられ</th><th>他家間</th><th>流局</th></tr></thead>
            <tbody>{lines.map((l, i) => l.ends && <tr key={i} className={i === 0 ? 'best' : ''}><td>{l.label}</td><td>{pct(l.win)}<small className="mg">（{pct(l.ends.riichiWin)}/{pct(l.ends.damaWin)}/{pct(l.ends.openWin)}）</small></td><td>{pct(l.ends.dealIn)}</td><td>{pct(l.ends.tsumoLoss)}</td><td>{pct(l.ends.sideRon)}</td><td>{pct(l.ends.draw)}</td></tr>)}</tbody>
          </table>
        </>}
        {ex.danger.length > 0 && <>
          <h4>今切ったときの放銃率（安全な順）</h4>
          <table className="hint-table danger">
            <thead><tr><th>牌</th><th>下家</th><th>対面</th><th>上家</th><th>合計</th></tr></thead>
            <tbody>{ex.danger.map(d => <tr key={d.pai}><td><Tile pai={d.pai} w={18} /></td>{d.seats.map((x, i) => <td key={i}>{risk(x)}</td>)}<td><b>{risk(d.total)}</b></td></tr>)}</tbody>
          </table>
        </>}
        <p className="muted small">見込みは、この{east ? '東風戦' : '半荘'}が終わったときのポイントの予測です。「{STYLES[bot]?.name}」の順位点（{STYLES[bot] ? placesOf(bot) : ''}）に、25,000点からの差（1万点で1）を足した単位で、▲はおすすめよりどれだけ低いか（本家 Miai の画面と同じ計算）。放銃率は「今その牌を切ったとき」、終わり方の放銃は「この局の最後まで」です。</p>
      </details>
      {ai && <Compare ai={ai} bot={bot} result={result} seat={seat} events={events} east={east} />}
      <Source kind="app" note="Claude が作った仕組みの文章。間違うことがあります" />
      <div className="hint-stance"><span className="badge">{ex.stance}</span> {ex.closeness}</div>
      <p className="hint-line">{ex.headline}</p>
      <ul className="hint-reasons">
        {ex.reasons.map((r, i) => <li key={i}><span className={`topic t-${r.topic}`}>{r.topic}</span>{r.text}</li>)}
      </ul>
      <div className="hint-now">{ex.now} ／ {ex.context}</div>
      <p className="muted small">Miai（Miai Mahjong by nanomena）は理由を言葉では出しません。解説は、上の数字と手牌の形からアプリが組み立てています。食い違って見えるときは、Miai の数字の方を見てください。</p>
    </div>
  );
}
