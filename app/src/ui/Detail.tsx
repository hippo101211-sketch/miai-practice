// The detailed what-to-discard: every river in order, calls and riichi, then Miai's answer for that exact position.
import React from 'react';
import type { AiClient } from '../ai/client.ts';
import type { StepAnalysisResult } from '../ai/protocol.ts';
import { buildPosition, checkPosition, chiWays, shownTiles, type Position, type RiverEntry } from '../game/position.ts';
import { applyEvents, emptyTable } from '../game/table.ts';
import { unseen } from '../game/count.ts';
import { kindOf, sortTiles, tileJa } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';
import { Board } from './Board.tsx';
import { HintPanel } from './HintPanel.tsx';
import { ValuePanel } from './ValuePanel.tsx';
import { ROWS, canAdd, count } from './Nanikiru.tsx';
import { SituationFields, useSituation, seatOf, scoresBySeat } from './Situation.tsx';

/** Rivers by position relative to us: 0 自分, 1 下家, 2 対面, 3 上家. A call's `by` is relative too. */
interface Draft { rivers: RiverEntry[][]; hand: string[]; drawn: string | null; dora: string | null; answer: boolean }
const REL = ['自分', '下家', '対面', '上家'];
const KEY = 'mj-detail-v1';
const empty: Draft = { rivers: [[], [], [], []], hand: [], drawn: null, dora: null, answer: false };
const loadDraft = (): Draft => { try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return empty; } };

type Target = { kind: 'hand' } | { kind: 'dora' } | { kind: 'river'; rel: number };

export function Detail({ ai, bot, onHome }: { ai: AiClient; bot: string; onHome: () => void }) {
  const [d, setD] = React.useState<Draft>(loadDraft);
  const [target, setTarget] = React.useState<Target>({ kind: 'river', rel: 0 });
  const [sel, setSel] = React.useState<{ rel: number; i: number } | null>(null);
  const [result, setResult] = React.useState<StepAnalysisResult | null | 'loading'>(null);
  const [asked, setAsked] = React.useState<{ p: Position; events: ReturnType<typeof buildPosition>['events'] } | null>(null);
  /** Folded away once Miai has been asked, so the answer sits right under the rivers and the hand. */
  const [edit, setEdit] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const clear = () => { setResult(null); setAsked(null); setError(null); };
  const sit = useSituation(clear);
  const { setup, rc, rule } = sit;
  const update = (f: (x: Draft) => Draft) => { setD(o => { const n = f(o); localStorage.setItem(KEY, JSON.stringify(n)); return n; }); clear(); };
  const width = Math.min(document.documentElement.clientWidth, 560);

  const me = seatOf(setup);
  const toSeat = (rel: number) => (me + rel) % 4;
  const position = (x: Draft): Position => ({
    bakaze: setup.bakaze, kyoku: setup.kyoku, honba: setup.honba, kyotaku: setup.kyotaku, scores: scoresBySeat(setup), me,
    dora: x.dora ?? '', hand: x.hand, drawn: x.answer ? null : x.drawn,
    rivers: [0, 1, 2, 3].map(seat => x.rivers[(seat - me + 4) % 4].map(e => (e.call ? { ...e, call: { ...e.call, by: toSeat(e.call.by) } } : e))),
  });
  const p = position(d);
  const myMelds = d.rivers.flat().filter(e => e.call?.by === 0).length;
  const need = 13 - 3 * myMelds;
  const all = shownTiles(p);
  const built = React.useMemo(() => {
    if (!d.dora) return { error: 'ドラ表示牌を入れてください。' };
    if (!d.answer && !d.drawn) return { error: d.hand.length < need ? `手牌をあと${need - d.hand.length}枚入れてください。` : 'ツモ牌を入れてください。' };
    const bad = checkPosition(p);
    if (bad) return { error: bad };
    try { return { built: buildPosition(p) }; } catch (e) { return { error: (e as Error).message }; }
  }, [d, setup]);
  const preview = React.useMemo(() => (built.built ? applyEvents(emptyTable(me), built.built.events) : null), [built]);

  const tap = (t: string) => {
    if (target.kind === 'dora') { if (d.dora === t || canAdd(all, t)) { update(x => ({ ...x, dora: t })); setTarget({ kind: 'river', rel: 0 }); } return; }
    if (!canAdd(all, t)) return;
    if (target.kind === 'hand') {
      if (d.hand.length < need) update(x => ({ ...x, hand: sortTiles([...x.hand, t]) }));
      else if (!d.answer && !d.drawn) update(x => ({ ...x, drawn: t }));
      return;
    }
    const rel = target.rel;
    update(x => ({ ...x, rivers: x.rivers.map((r, i) => (i === rel ? [...r, { pai: t, tsumogiri: false, riichi: false, call: null }] : r)) }));
    setSel({ rel, i: d.rivers[rel].length });
  };
  const setEntry = (rel: number, i: number, f: (e: RiverEntry) => RiverEntry | null) =>
    update(x => ({ ...x, rivers: x.rivers.map((r, k) => (k === rel ? r.flatMap((e, j) => (j === i ? (f(e) ? [f(e)!] : []) : [e])) : r)) }));
  const undo = () => {
    if (target.kind === 'hand') { if (d.drawn) update(x => ({ ...x, drawn: null })); else update(x => ({ ...x, hand: x.hand.slice(0, -1) })); return; }
    if (target.kind === 'river') { const r = d.rivers[target.rel]; if (r.length) { setEntry(target.rel, r.length - 1, () => null); setSel(null); } }
  };

  const ask = async () => {
    if (!built.built) return;
    setEdit(false); setSel(null); setAsked({ p, events: built.built.events }); setResult('loading'); setError(null);
    try { await ai.open('detail', me, bot); setResult(await ai.feed('detail', built.built.events, true)); }
    catch (e) { setResult(null); setError(String((e as Error)?.message ?? e)); }
  };

  // Folding the tile list must not leave the page scrolled past the hand: the answer opens with the hand still in view.
  React.useLayoutEffect(() => { if (result === 'loading') window.scrollTo(0, 0); }, [result]);
  const tw = Math.floor((width - 24) / 15);
  const pw = Math.floor((width - 30) / 10.9);
  const selEntry = sel ? d.rivers[sel.rel][sel.i] : null;
  const table = React.useMemo(() => (asked ? applyEvents(emptyTable(asked.p.me), asked.events) : null), [asked]);
  const left = React.useMemo(() => (table ? unseen(table) : {}), [table]);
  const handNow = asked ? sortTiles(asked.p.drawn ? [...asked.p.hand, asked.p.drawn] : asked.p.hand) : [];
  const noChoice = result && result !== 'loading' && !result.top_k.length;

  return (
    <div className="game nanikiru" style={{ width }}>
      <div className="topbar">
        <button className="link" onClick={onHome}>← トップへ</button>
        <b>何切る（詳細）</b>
        <span className="muted small">Miai Mahjong by nanomena</span>
      </div>
      {edit && !all.length && <p className="muted small nk-lead">4人の捨て牌を切られた順に入れ、鳴き・リーチ・ツモ切りも付けると、その局面で Miai が何を選ぶかを出します。</p>}

      {edit && <div className="dt-mode">
        <button className={`tg${!d.answer ? ' on' : ''}`} onClick={() => update(x => ({ ...x, answer: false }))}>自分のツモ番</button>
        <button className={`tg${d.answer ? ' on' : ''}`} onClick={() => update(x => ({ ...x, answer: true, drawn: null }))}>他家の捨て牌に答える（鳴くか）</button>
      </div>}

      <div className={`dt-rows${edit ? '' : ' fold'}`} onClickCapture={() => setEdit(true)}>
        {[0, 1, 2, 3].map(rel => (
          <div key={rel} className={`dt-row${target.kind === 'river' && target.rel === rel ? ' on' : ''}`} onClick={() => setTarget({ kind: 'river', rel })}>
            <span className="dt-name">{REL[rel]}の河</span>
            <span className="dt-tiles">
              {d.rivers[rel].map((e, i) => (
                <span key={i} className={`dt-t${sel?.rel === rel && sel.i === i ? ' sel' : ''}`} onClick={ev => { ev.stopPropagation(); setTarget({ kind: 'river', rel }); setSel({ rel, i }); }}>
                  <Tile pai={e.pai} w={tw} giri={e.tsumogiri} side={e.riichi} called={!!e.call} />
                  {e.call && <small>{REL[e.call.by]}{e.call.type === 'chi' ? 'チー' : 'ポン'}</small>}
                </span>
              ))}
              {!d.rivers[rel].length && <span className="muted small">（タップしてから下の牌を押す）</span>}
            </span>
          </div>
        ))}
        <div className={`dt-row${target.kind === 'hand' ? ' on' : ''}`} onClick={() => setTarget({ kind: 'hand' })}>
          <span className="dt-name">手牌</span>
          <span className="dt-tiles">
            {d.hand.map((t, i) => <span key={i} className="dt-t" onClick={ev => { ev.stopPropagation(); update(x => ({ ...x, hand: x.hand.filter((_, j) => j !== i) })); }}><Tile pai={t} w={tw} /></span>)}
            {!d.answer && <span className="gap" />}
            {!d.answer && (d.drawn
              ? <span className="dt-t" onClick={ev => { ev.stopPropagation(); update(x => ({ ...x, drawn: null })); }}><Tile pai={d.drawn} w={tw} /></span>
              : <span className="muted small">ツモ</span>)}
            <span className="muted small"> {d.hand.length}/{need}枚</span>
          </span>
        </div>
        <div className={`dt-row${target.kind === 'dora' ? ' on' : ''}`} onClick={() => setTarget({ kind: 'dora' })}>
          <span className="dt-name">ドラ表示</span>
          <span className="dt-tiles">{d.dora ? <Tile pai={d.dora} w={tw} /> : <span className="muted small">未選択</span>}</span>
        </div>
      </div>

      {error && <p className="error small">Miai に聞けませんでした：{error}</p>}
      {noChoice && <p className="nk-note">この局面では、あなたに選べる行動がありません（鳴けない牌など）。</p>}
      {asked && result !== null && !noChoice && <HintPanel left={left} result={result} events={asked.events} seat={asked.p.me} hand={handNow} onClose={() => { clear(); setEdit(true); }} />}
      {asked && result && result !== 'loading' && !noChoice && (
        <ValuePanel result={result} seat={asked.p.me} setup={setup} rule={rule} allLast={setup.bakaze === (rc.length === 'half' ? 'S' : 'E') && setup.kyoku === 4} />
      )}

      {selEntry && sel && (
        <div className="dt-edit">
          <div className="dt-edit-head"><b>{REL[sel.rel]}の{sel.i + 1}枚目：{tileJa(selEntry.pai)}</b><button className="link" onClick={() => setSel(null)}>閉じる</button></div>
          <div className="dt-edit-row">
            {sel.rel !== 0 && <button className={`tg${selEntry.tsumogiri ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, tsumogiri: !e.tsumogiri }))}>ツモ切り</button>}
            <button className={`tg${selEntry.riichi ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, riichi: !e.riichi }))}>リーチ宣言牌</button>
            <button className="tg" onClick={() => { setEntry(sel.rel, sel.i, () => null); setSel(null); }}>この牌を消す</button>
          </div>
          <div className="dt-edit-row">
            <span className="small">鳴かれた：</span>
            <button className={`tg${!selEntry.call ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, call: null }))}>なし</button>
            {[1, 2, 3].map(k => (sel.rel + k) % 4).map(by => (
              <button key={`p${by}`} className={`tg${selEntry.call?.by === by && selEntry.call.type === 'pon' ? ' on' : ''}`}
                onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, call: { by, type: 'pon', consumed: [kindOf(e.pai), kindOf(e.pai)] } }))}>{REL[by]}ポン</button>
            ))}
          </div>
          {chiWays(selEntry.pai).length > 0 && (
            <div className="dt-edit-row">
              <span className="small">{REL[(sel.rel + 1) % 4]}チー：</span>
              {chiWays(selEntry.pai).map(w => {
                const by = (sel.rel + 1) % 4;
                const on = selEntry.call?.type === 'chi' && selEntry.call.consumed.map(kindOf).join() === w.join();
                return <button key={w.join()} className={`tg dt-chi${on ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, call: { by, type: 'chi', consumed: w } }))}>{w.map(t => <Tile key={t} pai={t} w={14} />)}</button>;
              })}
            </div>
          )}
          <p className="muted small">鳴いた人の次の捨て牌が、鳴いた後に切った牌になります。</p>
        </div>
      )}

      {edit && <>
      <p className="nk-step">{target.kind === 'dora' ? 'ドラ表示牌をタップ' : target.kind === 'hand' ? (d.hand.length < need ? `手牌をタップ（あと${need - d.hand.length}枚）` : d.answer ? '手牌はそろいました' : d.drawn ? '手牌とツモがそろいました' : 'ツモ牌をタップ') : `${REL[target.rel]}の捨て牌を、切られた順にタップ`}</p>
      <div className={`nk-palette${target.kind === 'dora' ? ' dora' : ''}`}>
        {ROWS.map((row, r) => (
          <div key={r} className="nk-row">
            {row.map(t => {
              const rest = t.endsWith('r') ? (all.includes(t) ? 0 : Math.min(1, 4 - count(all, t))) : 4 - count(all, t);
              return (
                <button key={t} type="button" className="nk-cell" disabled={target.kind !== 'dora' && !canAdd(all, t)} onClick={() => tap(t)}>
                  <Tile pai={t} w={pw} /><small>×{Math.max(0, rest)}</small>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="nk-buttons">
        <button onClick={undo}>1枚戻す</button>
        <button onClick={() => { if (confirm('入れた局面を全部消しますか？')) { update(() => empty); setSel(null); } }}>全部消す</button>
      </div>
      </>}

      <SituationFields {...sit} />

      {preview && (
        <details className="nk-sit" open>
          <summary>この局面（確認用）</summary>
          <Board s={preview} size={width - 36} open={null} />
        </details>
      )}
      <p className="muted small nk-note">点数は「今の点数」（このリーチ棒を払った後）で入れてください。暗槓・明槓・加槓はまだ入れられません。自分の捨て牌は、すべてツモ切り扱いで Miai に渡しています。</p>
      <div className="nk-bar">
        <span className={`msg${built.error ? ' warn' : ''}`}>{result === 'loading' ? 'Miai が考えています…' : built.error ?? (result ? '河や手牌をタップすると直して聞き直せます' : '準備できました')}</span>
        <button className="primary" disabled={!built.built || result === 'loading'} onClick={ask}>Miai に聞く</button>
      </div>
    </div>
  );
}
