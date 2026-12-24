// The detailed what-to-discard: every river in order, calls and riichi, then Miai's answer for that exact position.
import React from 'react';
import { ALL, type AiClient } from '../ai/client.ts';
import type { Answer } from '../ai/protocol.ts';
import { backTo, buildPosition, callWays, checkPosition, chiWays, cutAfterCall, kanCount, meldCount, shownTiles, type OwnKan, type Position, type RiverEntry } from '../game/position.ts';
import { decodeShare, emptyDraft as empty, encodeShare, type Draft } from '../game/share.ts';
import { applyEvents, emptyTable } from '../game/table.ts';
import { unseen } from '../game/count.ts';
import { kindOf, sortTiles, tileJa } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';
import { Board } from './Board.tsx';
import { HintPanel } from './HintPanel.tsx';
import { ROWS, canAdd, count } from './Nanikiru.tsx';
import { SETUP_KEY, SituationFields, useSituation, seatOf, scoresBySeat, type Setup } from './Situation.tsx';

const REL = ['自分', '下家', '対面', '上家'];
const KEY = 'mj-detail-v1';
const loadDraft = (): Draft => { try { return { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return empty; } };

/** A position in the address (a copied link) becomes the one being edited. */
export function openShared(): boolean {
  const got = decodeShare(location.hash);
  if (!got) return false;
  localStorage.setItem(KEY, JSON.stringify(got.draft)); localStorage.setItem(SETUP_KEY, JSON.stringify(got.setup));
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}

/** `i` −1 is a kan in the turn we are asked about. */
type Target = { kind: 'hand' } | { kind: 'dora'; i: number } | { kind: 'kan'; rel: number; i: number } | { kind: 'river'; rel: number };

export function Detail({ ai, bot, onHome }: { ai: AiClient; bot: string; onHome: () => void }) {
  const [d, setD] = React.useState<Draft>(loadDraft);
  const [target, setTarget] = React.useState<Target>({ kind: 'river', rel: 0 });
  const [sel, setSel] = React.useState<{ rel: number; i: number } | null>(null);
  const [result, setResult] = React.useState<Answer | null | 'loading'>(null);
  const [asked, setAsked] = React.useState<{ p: Position; events: ReturnType<typeof buildPosition>['events'] } | null>(null);
  /** Folded away once Miai has been asked, so the answer sits right under the rivers and the hand. */
  const [edit, setEdit] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const clear = () => { setResult(null); setAsked(null); setError(null); };
  const sit = useSituation(clear);
  const { setup } = sit;
  /** Earlier and undone versions; going back to a discard can change the scores too, so they are kept along. */
  const [past, setPast] = React.useState<{ d: Draft; setup: Setup }[]>([]);
  const [future, setFuture] = React.useState<{ d: Draft; setup: Setup }[]>([]);
  const [done, setDone] = React.useState(0);
  const [copied, setCopied] = React.useState('');
  const show = (n: Draft) => { localStorage.setItem(KEY, JSON.stringify(n)); setD(n); setCopied(''); clear(); };
  const update = (f: (x: Draft) => Draft) => { setPast(h => [...h.slice(-99), { d, setup }]); setFuture([]); show(f(d)); };
  const undo = () => { if (!past.length) return; setFuture(h => [{ d, setup }, ...h]); setPast(past.slice(0, -1)); setSel(null); const to = past[past.length - 1]; sit.setSetup(to.setup); show(to.d); };
  const redo = () => { if (!future.length) return; setPast(h => [...h, { d, setup }]); setFuture(future.slice(1)); setSel(null); sit.setSetup(future[0].setup); show(future[0].d); };
  const width = Math.min(document.documentElement.clientWidth, 560);

  const me = seatOf(setup);
  const toSeat = (rel: number) => (me + rel) % 4;
  const position = (x: Draft): Position => ({
    bakaze: setup.bakaze, kyoku: setup.kyoku, honba: setup.honba, kyotaku: setup.kyotaku, scores: scoresBySeat(setup), me,
    dora: x.dora ?? '', kanDora: x.kanDora, hand: x.hand, drawn: x.drawn, answer: x.answer, kansNow: x.kansNow,
    rivers: [0, 1, 2, 3].map(seat => x.rivers[(seat - me + 4) % 4].map(e => (e.call ? { ...e, call: { ...e.call, by: toSeat(e.call.by) } } : e))),
  });
  /** Our chi or pon is the last thing written: we are asked what to cut, with one tile more in hand and no draw. */
  const cut = cutAfterCall(position(d));
  const answering = d.answer && !cut;
  const p: Position = { ...position(d), answer: answering, drawn: answering ? null : d.drawn };
  const myMelds = meldCount(p, me);
  const need = 13 - 3 * myMelds;
  const kans = kanCount(p);
  const extraName = cut ? 'もう1枚' : 'ツモ';
  const all = shownTiles(p);
  const built = React.useMemo(() => {
    if (!d.dora) return { error: 'ドラ表示牌を入れてください。' };
    if (!answering && !d.drawn) return { error: d.hand.length < need ? `手牌をあと${need - d.hand.length}枚入れてください。` : cut ? '鳴いた後の手牌を、もう1枚入れてください。' : 'ツモ牌を入れてください。' };
    const bad = checkPosition(p);
    if (bad) return { error: bad };
    try { return { built: buildPosition(p) }; } catch (e) { return { error: (e as Error).message }; }
  }, [d, setup]);
  const preview = React.useMemo(() => (built.built ? applyEvents(emptyTable(me), built.built.events) : null), [built]);

  const tap = (t: string) => {
    if (target.kind === 'dora') {
      if (!canAdd(all, t)) return;
      const i = target.i;
      update(x => (i === 0 ? { ...x, dora: t } : { ...x, kanDora: i > x.kanDora.length ? [...x.kanDora, t] : x.kanDora.map((v, j) => (j === i - 1 ? t : v)) }));
      setTarget(d.kanDora.length + (i > d.kanDora.length ? 1 : 0) < kans ? { kind: 'dora', i: Math.max(i, d.kanDora.length) + 1 } : i === 0 ? { kind: 'river', rel: 0 } : { kind: 'hand' });
      return;
    }
    if (target.kind === 'kan') { if (count(all, t) === 0) { addKan(target.rel, target.i, { type: 'ankan', kind: kindOf(t) }); setTarget(target.i < 0 ? { kind: 'hand' } : { kind: 'river', rel: target.rel }); } return; }
    if (!canAdd(all, t)) return;
    if (target.kind === 'hand') {
      if (d.hand.length < need) update(x => ({ ...x, hand: sortTiles([...x.hand, t]) }));
      else if (!answering && !d.drawn) update(x => ({ ...x, drawn: t }));
      return;
    }
    const rel = target.rel;
    update(x => ({ ...x, rivers: x.rivers.map((r, i) => (i === rel ? [...r, { pai: t, tsumogiri: false, riichi: false, call: null }] : r)) }));
    setSel({ rel, i: d.rivers[rel].length });
  };
  const setEntry = (rel: number, i: number, f: (e: RiverEntry) => RiverEntry | null) =>
    update(x => ({ ...x, rivers: x.rivers.map((r, k) => (k === rel ? r.flatMap((e, j) => (j === i ? (f(e) ? [f(e)!] : []) : [e])) : r)) }));
  const addKan = (rel: number, i: number, k: OwnKan) => (i < 0 ? update(x => ({ ...x, kansNow: [...x.kansNow, k] })) : setEntry(rel, i, e => ({ ...e, kans: [...(e.kans ?? []), k] })));
  const dropKan = (rel: number, i: number, j: number) => (i < 0 ? update(x => ({ ...x, kansNow: x.kansNow.filter((_, n) => n !== j) })) : setEntry(rel, i, e => ({ ...e, kans: (e.kans ?? []).filter((_, n) => n !== j) })));
  /** Back to the moment of a discard: everything after it goes. */
  const goBack = (rel: number, i: number) => {
    let b: Position;
    try { b = backTo(p, toSeat(rel), i); } catch (e) { setError((e as Error).message); return; }
    const toRel = (seat: number) => (seat - me + 4) % 4;
    update(() => ({
      rivers: [0, 1, 2, 3].map(r => b.rivers[toSeat(r)].map(e => (e.call ? { ...e, call: { ...e.call, by: toRel(e.call.by) } } : e))),
      hand: b.hand, drawn: b.drawn, dora: b.dora, kanDora: b.kanDora, kansNow: b.kansNow, answer: b.answer,
    }));
    sit.setSetup({ scores: [0, 1, 2, 3].map(r => b.scores[toSeat(r)]), kyotaku: b.kyotaku });
    setSel(null); setTarget({ kind: 'hand' });
  };
  const share = async () => {
    const url = location.origin + location.pathname + encodeShare(d, setup);
    try { await navigator.clipboard.writeText(url); setCopied('リンクをコピーしました。開くとこの局面になります。'); }
    catch { window.prompt('このリンクをコピーしてください', url); }
  };
  /** The kans a seat makes in one turn: listed, added and taken back. */
  const kanRow = (rel: number, i: number, made: OwnKan[]) => {
    const pons = [...new Set(d.rivers.flat().filter(e => e.call?.by === rel && e.call.type === 'pon').map(e => kindOf(e.pai)))]
      .filter(k => !d.rivers[rel].some(e => e.kans?.some(x => x.kind === k)) && !(rel === 0 && d.kansNow.some(x => x.kind === k)));
    const picking = target.kind === 'kan' && target.rel === rel && target.i === i;
    return (
      <div className="dt-edit-row">
        <span className="small">{i < 0 ? 'ツモった後のカン：' : '切る前のカン：'}</span>
        {made.map((k, j) => <button key={j} className="tg on dt-chi" onClick={() => dropKan(rel, i, j)}>{k.type === 'ankan' ? '暗槓' : '加槓'}<Tile pai={k.kind} w={14} />×</button>)}
        <button className={`tg${picking ? ' on' : ''}`} onClick={() => setTarget(picking ? { kind: 'hand' } : { kind: 'kan', rel, i })}>{picking ? '下の牌を選ぶ' : '＋暗槓'}</button>
        {pons.map(k => <button key={k} className="tg dt-chi" onClick={() => addKan(rel, i, { type: 'kakan', kind: k })}>＋加槓<Tile pai={k} w={14} /></button>)}
      </div>
    );
  };

  const ask = async () => {
    if (!built.built) return;
    setEdit(false); setSel(null); setAsked({ p, events: built.built.events }); setResult('loading'); setDone(0); setError(null);
    try { await ai.open('detail', me, bot, setup.east, ALL); setResult(await ai.ask('detail', built.built.events, setDone)); }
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
        <button className={`tg${!answering ? ' on' : ''}`} onClick={() => update(x => ({ ...x, answer: false }))}>{cut ? '鳴いた後に何を切るか' : '自分のツモ番'}</button>
        <button className={`tg${answering ? ' on' : ''}`} disabled={cut} onClick={() => update(x => ({ ...x, answer: true, drawn: null, kansNow: [] }))}>他家の捨て牌に答える（鳴くか）</button>
      </div>}

      <div className={`dt-rows${edit ? '' : ' fold'}`} onClickCapture={() => setEdit(true)}>
        {[0, 1, 2, 3].map(rel => (
          <div key={rel} className={`dt-row${target.kind === 'river' && target.rel === rel ? ' on' : ''}`} onClick={() => setTarget({ kind: 'river', rel })}>
            <span className="dt-name">{REL[rel]}の河</span>
            <span className="dt-tiles">
              {d.rivers[rel].map((e, i) => (
                <span key={i} className={`dt-t${sel?.rel === rel && sel.i === i ? ' sel' : ''}`} onClick={ev => { ev.stopPropagation(); setTarget({ kind: 'river', rel }); setSel({ rel, i }); }}>
                  <Tile pai={e.pai} w={tw} giri={e.tsumogiri} side={e.riichi} called={!!e.call} />
                  {e.call && <small>{REL[e.call.by]}{{ chi: 'チー', pon: 'ポン', daiminkan: 'カン' }[e.call.type]}</small>}
                  {!!e.kans?.length && <small>{e.kans.map(k => (k.type === 'ankan' ? '暗槓' : '加槓')).join('')}後</small>}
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
            {!answering && <span className="gap" />}
            {!answering && (d.drawn
              ? <span className="dt-t" onClick={ev => { ev.stopPropagation(); update(x => ({ ...x, drawn: null })); }}><Tile pai={d.drawn} w={tw} /></span>
              : <span className="muted small">{extraName}</span>)}
            <span className="muted small"> {d.hand.length}/{need}枚</span>
            {d.kansNow.map((k, j) => <span key={`k${j}`} className="dt-kan">{k.type === 'ankan' ? '暗槓' : '加槓'}<Tile pai={k.kind} w={14} /></span>)}
          </span>
        </div>
        <div className={`dt-row${target.kind === 'dora' ? ' on' : ''}`} onClick={() => setTarget({ kind: 'dora', i: d.dora && !built.built && d.kanDora.length < kans ? d.kanDora.length + 1 : 0 })}>
          <span className="dt-name">ドラ表示</span>
          <span className="dt-tiles">{d.dora ? <span className="dt-t" onClick={ev => { ev.stopPropagation(); setTarget({ kind: 'dora', i: 0 }); }}><Tile pai={d.dora} w={tw} /></span> : <span className="muted small">未選択</span>}
            {d.kanDora.map((t, i) => <span key={i} className="dt-t" onClick={ev => { ev.stopPropagation(); update(x => ({ ...x, kanDora: x.kanDora.filter((_, j) => j !== i) })); }}><Tile pai={t} w={tw} /></span>)}
            {!built.built && d.kanDora.length < kans && <span className="muted small">カンの分（{d.kanDora.length}/{kans}枚）</span>}</span>
        </div>
      </div>

      {error && <p className="error small">Miai に聞けませんでした：{error}</p>}
      {noChoice && <p className="nk-note">この局面では、あなたに選べる行動がありません（鳴けない牌など）。</p>}
      {asked && result !== null && !noChoice && <HintPanel left={left} result={result} events={asked.events} seat={asked.p.me} hand={handNow} bot={bot} east={setup.east} ai={ai} done={done} onClose={() => { clear(); setEdit(true); }} />}

      {selEntry && sel && (
        <div className="dt-edit">
          <div className="dt-edit-head"><b>{REL[sel.rel]}の{sel.i + 1}枚目：{tileJa(selEntry.pai)}</b><button className="link" onClick={() => setSel(null)}>閉じる</button></div>
          <div className="dt-edit-row">
            {<button className={`tg${selEntry.tsumogiri ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, tsumogiri: !e.tsumogiri }))}>ツモ切り</button>}
            <button className={`tg${selEntry.riichi ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, riichi: !e.riichi }))}>リーチ宣言牌</button>
            <button className="tg" onClick={() => { setEntry(sel.rel, sel.i, () => null); setSel(null); }}>この牌を消す</button>
          </div>
          <div className="dt-edit-row">
            <span className="small">鳴かれた：</span>
            <button className={`tg${!selEntry.call ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, call: null }))}>なし</button>
            {[1, 2, 3].map(k => (sel.rel + k) % 4).flatMap(by => (['pon', 'daiminkan'] as const).flatMap(type => callWays(selEntry.pai, type).map(w => (
              <button key={`${type}${by}${w.join()}`} className={`tg${selEntry.call?.by === by && selEntry.call.type === type && selEntry.call.consumed.join() === w.join() ? ' on' : ''}`}
                onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, call: { by, type, consumed: w } }))}>{REL[by]}{type === 'pon' ? 'ポン' : 'カン'}{type === 'pon' && w.some(t => t.endsWith('r')) ? '（赤あり）' : ''}</button>
            ))))}
          </div>
          {chiWays(selEntry.pai).length > 0 && (
            <div className="dt-edit-row">
              <span className="small">{REL[(sel.rel + 1) % 4]}チー：</span>
              {chiWays(selEntry.pai).map(w => {
                const by = (sel.rel + 1) % 4;
                const on = selEntry.call?.type === 'chi' && selEntry.call.consumed.join() === w.join();
                return <button key={w.join()} className={`tg dt-chi${on ? ' on' : ''}`} onClick={() => setEntry(sel.rel, sel.i, e => ({ ...e, call: { by, type: 'chi', consumed: w } }))}>{w.map(t => <Tile key={t} pai={t} w={14} />)}</button>;
              })}
            </div>
          )}
          {kanRow(sel.rel, sel.i, selEntry.kans ?? [])}
          <div className="dt-edit-row"><button className="tg" disabled={!built.built} onClick={() => goBack(sel.rel, sel.i)}>{sel.rel === 0 ? 'これを切る前の局面に戻す' : 'これが切られた時点に戻す'}</button></div>
          <p className="muted small">鳴いた人の次の捨て牌が、鳴いた後に切った牌になります。鳴いたのが自分で、次の捨て牌がなければ「何を切るか」を聞けます。</p>
        </div>
      )}

      {edit && <>
      {!sel && (target.kind === 'hand' || (target.kind === 'kan' && target.i < 0)) && !answering && !cut && <div className="dt-edit">{kanRow(0, -1, d.kansNow)}</div>}
      <p className="nk-step">{target.kind === 'dora' ? (target.i === 0 ? 'ドラ表示牌をタップ' : 'カンで増えたドラ表示牌をタップ') : target.kind === 'kan' ? '暗槓する牌をタップ' : target.kind === 'hand' ? (d.hand.length < need ? `手牌をタップ（あと${need - d.hand.length}枚）` : answering ? '手牌はそろいました' : d.drawn ? '手牌がそろいました' : cut ? '残りの1枚をタップ' : 'ツモ牌をタップ') : `${REL[target.rel]}の捨て牌を、切られた順にタップ`}</p>
      <div className={`nk-palette${target.kind === 'dora' || target.kind === 'kan' ? ' dora' : ''}`}>
        {ROWS.map((row, r) => (
          <div key={r} className="nk-row">
            {row.map(t => {
              const rest = t.endsWith('r') ? (all.includes(t) ? 0 : Math.min(1, 4 - count(all, t))) : 4 - count(all, t);
              return (
                <button key={t} type="button" className="nk-cell" disabled={target.kind === 'kan' ? count(all, t) > 0 || t.endsWith('r') : !canAdd(all, t)} onClick={() => tap(t)}>
                  <Tile pai={t} w={pw} /><small>×{Math.max(0, rest)}</small>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="nk-buttons">
        <button onClick={undo} disabled={!past.length}>元に戻す</button>
        <button onClick={redo} disabled={!future.length}>やり直す</button>
        <button onClick={() => { update(x => ({ ...x, hand: [], drawn: null, kansNow: [] })); setTarget({ kind: 'hand' }); }}>手牌を消す</button>
        <button onClick={() => { update(x => ({ ...x, rivers: [[], [], [], []], kanDora: [], kansNow: [] })); setSel(null); setTarget({ kind: 'river', rel: 0 }); }}>河を消す</button>
        <button onClick={() => { update(() => empty); setSel(null); }}>全部消す</button>
      </div>
      </>}

      <SituationFields {...sit} />
      <div className="nk-buttons"><button onClick={share} disabled={!all.length}>この局面のリンクをコピー</button></div>
      {copied && <p className="nk-note small">{copied}</p>}

      {preview && (
        <details className="nk-sit" open>
          <summary>この局面（確認用）</summary>
          <Board s={preview} size={width - 36} open={null} />
        </details>
      )}
      <p className="muted small nk-note">点数は「今の点数」（このリーチ棒を払った後）で入れてください。自分の途中のツモは入力しないので、手出しの巡は「今の手牌のどれかを引いた」ものとして Miai に渡しています。</p>
      <div className="nk-bar">
        <span className={`msg${built.error ? ' warn' : ''}`}>{result === 'loading' ? 'Miai が考えています…' : built.error ?? (result ? '河や手牌をタップすると直して聞き直せます' : '準備できました')}</span>
        <button className="primary" disabled={!built.built || result === 'loading'} onClick={ask}>Miai に聞く</button>
      </div>
    </div>
  );
}
