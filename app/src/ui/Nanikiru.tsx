// What-to-discard practice: the player sets up a hand, Miai picks the discard and the hint panel explains it.
import React from 'react';
import type { AiClient } from '../ai/client.ts';
import type { MjaiEvent, StepAnalysisResult } from '../ai/protocol.ts';
import { applyEvents, emptyTable } from '../game/table.ts';
import { unseen, KINDS } from '../game/count.ts';
import { kindOf, sortTiles, tileJa, WIND } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';
import { HandRow, moveSlot, slotOf, sortSlots, type Slot } from './HandRow.tsx';
import { HintPanel } from './HintPanel.tsx';
import { PhotoButton, type PhotoTile } from './Photo.tsx';
import { ValuePanel } from './ValuePanel.tsx';
import { SituationFields, useSituation, seatOf, scoresBySeat, type Setup } from './Situation.tsx';

const WINDS = ['E', 'S', 'W', 'N'];
export const ROWS = [
  ...['m', 'p', 's'].map(x => ['1', '2', '3', '4', '5', '5r', '6', '7', '8', '9'].map(n => (n === '5r' ? `5${x}r` : `${n}${x}`))),
  ['E', 'S', 'W', 'N', 'P', 'F', 'C'],
];
export const count = (ts: string[], k: string) => ts.filter(t => kindOf(t) === kindOf(k)).length;
export function canAdd(all: string[], t: string) {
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

export function Nanikiru({ ai, bot, onHome }: { ai: AiClient; bot: string; onHome: () => void }) {
  const [slots, setSlots] = React.useState<Slot[]>([]);
  const tiles = slots.flatMap(s => (s.pai ? [s.pai] : []));
  /** Every place is filled and the last one is the draw. */
  const full = slots.length === 14 && tiles.length === 14;
  const [dora, setDora] = React.useState<string | null>(null);
  const [pickDora, setPickDora] = React.useState(false);
  const [doraRandom, setDoraRandom] = React.useState(false);
  /** The chosen place in the hand: the next tile tapped below goes there. */
  const [sel, setSel] = React.useState<number | null>(null);
  /** The tile list is open while the hand is being made, and folded away once Miai has been asked. */
  const [edit, setEdit] = React.useState(true);
  const [note, setNote] = React.useState('');
  const sit = useSituation(() => clearResult());
  const { setup, rc, rule } = sit;
  const [result, setResult] = React.useState<StepAnalysisResult | null | 'loading'>(null);
  const [asked, setAsked] = React.useState<{ events: MjaiEvent[]; hand: string[]; seat: number; setup: Setup } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const width = Math.min(document.documentElement.clientWidth, 560);

  const all = dora ? [...tiles, dora] : tiles;
  const clearResult = () => { setResult(null); setAsked(null); setError(null); };
  const tap = (t: string) => {
    if (pickDora) { if (dora === t || canAdd(tiles, t)) { setDora(t); setDoraRandom(false); setPickDora(false); clearResult(); } return; }
    const at = sel ?? slots.findIndex(s => !s.pai);
    if (at >= 0) {
      if (!canAdd(others, t)) return;
      put(slots.map((s, j) => (j === at ? { ...s, pai: t, sure: true } : s)));
      return;
    }
    if (slots.length >= 14 || !canAdd(all, t)) return;
    put([...slots, slotOf(t)]);
  };
  /** A hand typed in from scratch is kept sorted; with photos, or once the player has moved a tile, every tile stays where it is. */
  const free = React.useRef(false);
  const put = (n: Slot[]) => {
    const ready = n.every(s => s.pai);
    setSlots(ready && !free.current && !n.some(s => s.pic) ? [...sortSlots(n.slice(0, 13)), ...n.slice(13)] : n);
    setSel(null); clearResult();
    // The fourteenth tile is the draw; the dora indicator comes next.
    if (ready && n.length === 14 && !dora) setPickDora(true);
  };
  const remove = (i: number) => { setSlots(slots.map((s, j) => (j === i ? { ...s, pai: null } : s))); setSel(i); clearResult(); };
  const undoOne = () => {
    let i = slots.length - 1; while (i >= 0 && !slots[i].pai) i--;
    if (i < 0) return;
    if (slots[i].pic) { remove(i); return; }
    setSlots(slots.slice(0, i)); setSel(null); clearResult();
  };
  const others = sel === null ? all : [...slots.flatMap((s, j) => (s.pai && j !== sel ? [s.pai] : [])), ...(dora ? [dora] : [])];
  const tapHand = (i: number) => {
    setPickDora(false); setEdit(true);
    if (sel !== i) setSel(i); else if (slots[i].pai) remove(i); else setSel(null);
  };
  const slide = (from: number, to: number) => { if (from !== 13 && to !== 13) free.current = true; setSlots(moveSlot(slots, from, to)); setSel(null); clearResult(); };
  const fromPhoto = (read: PhotoTile[]) => {
    const h: string[] = [], got: Slot[] = [];
    let twoReds = false;
    for (const t of read) {
      let pai = t.pai, sure = t.p >= 0.6;
      if (pai.endsWith('r') && h.includes(pai)) { pai = pai.slice(0, 2); twoReds = true; }
      if (count(h, pai) >= 4) sure = false;
      h.push(pai); got.push(slotOf(pai, t.pic, sure));
    }
    // The dora is not read from the photo: put any tile there and let the player change it.
    const spare = KINDS.filter(k => count(h, k) < 4);
    free.current = false;
    setSlots([...sortSlots(got.slice(0, 13)), ...got.slice(13)]); setSel(null);
    setDora(spare[Math.floor(Math.random() * spare.length)]); setDoraRandom(true); setPickDora(false); setEdit(false);
    setNote(twoReds ? '赤5が2枚ありましたが、このアプリでは1枚までなので、もう1枚は普通の5にしました。' : '');
    clearResult();
  };
  const tooMany = tiles.find((t, i) => count(tiles.slice(0, i), t) >= 4);
  const clearAll = () => { free.current = false; setSlots([]); setSel(null); setNote(''); setDora(null); setDoraRandom(false); setPickDora(false); setEdit(true); clearResult(); };
  const random = () => { const d = randomDeal(); free.current = false; setSlots([...sortTiles(d.hand.slice(0, 13)), d.hand[13]].map(t => slotOf(t))); setSel(null); setNote(''); setDora(d.dora); setDoraRandom(false); clearResult(); };

  const ask = async () => {
    if (!full || !dora || tooMany) return;
    setSel(null); setPickDora(false); setEdit(false);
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
  // Folding the tile list must not leave the page scrolled past the hand: the answer opens with the hand still in view.
  React.useLayoutEffect(() => { if (result === 'loading') window.scrollTo(0, 0); }, [result]);
  const done = !!result && result !== 'loading';
  const pw = Math.floor((width - 30) / 10.9);
  const hw = Math.floor((width - 24) / 15);

  return (
    <div className="game nanikiru" style={{ width }}>
      <div className="topbar">
        <button className="link" onClick={onHome}>← トップへ</button>
        <b>何切る（簡易）</b>
        <span className="muted small">Miai Mahjong by nanomena</span>
      </div>
      <HandRow slots={slots} w={hw} sel={sel} onTap={tapHand} onMove={slide}
        lift={(t, drawn) => bestPai !== null && bestPai === t && (drawn ? best?.tsumogiri !== false : true)} />

      <div className="nk-opts">
        <button className={`nk-dora${pickDora ? ' on' : ''}`} onClick={() => { setPickDora(v => !v); setSel(null); setEdit(true); }}>
          ドラ表示 {dora ? <Tile pai={dora} w={18} /> : <span className="muted">未選択</span>}{doraRandom && <span className="nk-warn">ランダム・変更</span>}
        </button>
        <PhotoButton width={width} onRead={fromPhoto} />
        {!done && slots.length > 0 && <span className="muted small">{sel === null ? 'タップで入れ替え・横にスライドで移動（右端がツモ）' : slots[sel]?.pai ? '下から正しい牌を選ぶ（もう一度押すと消す）' : 'ここに入れる牌を下から選ぶ'}</span>}
      </div>
      {!slots.length && <p className="muted small nk-lead">手牌14枚とドラ表示牌を入れると、Miai が何を切るかと、その理由を出します。</p>}
      {slots.some(x => x.pic) && !done && <p className="nk-note small">{slots.some(x => x.pai && !x.sure) ? <span className="nk-warn">黄色の牌は自信がありません。下の写真と見比べてください。</span> : '牌の下が写真です。違っていたら、その牌をタップして直せます。'}</p>}
      {note && <p className="nk-note small nk-warn">{note}</p>}
      {tooMany && <p className="nk-note small nk-warn">{tileJa(tooMany)}が5枚以上あります。違う牌を直してください。</p>}

      {edit && <>
      <div className={`nk-palette${pickDora || sel !== null ? ' dora' : ''}`}>
        {ROWS.map((row, r) => (
          <div key={r} className="nk-row">
            {row.map(t => {
              const rest = t.endsWith('r') ? (all.includes(t) ? 0 : Math.min(1, 4 - count(all, t))) : 4 - count(all, t);
              const off = !pickDora && (sel !== null ? !canAdd(others, t) : full || !canAdd(all, t));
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
        <button onClick={clearAll}>全部消す</button>
        <button onClick={random}>ランダム</button>
      </div>
      </>}
      {error && <p className="error small">Miai に聞けませんでした：{error}</p>}

      {asked && result !== null && <HintPanel left={left} result={result} events={asked.events} seat={asked.seat} hand={asked.hand} onClose={() => { clearResult(); setEdit(true); }} />}
      {asked && result && result !== 'loading' && (
        <ValuePanel result={result} seat={asked.seat} setup={asked.setup} rule={rule} allLast={asked.setup.bakaze === (rc.length === 'half' ? 'S' : 'E') && asked.setup.kyoku === 4} />
      )}
      {asked && result && result !== 'loading' && (
        <p className="muted small nk-note">
          {tileJa(dora ?? '')}表示・{asked.setup.bakaze === 'E' ? '東' : '南'}{asked.setup.kyoku}局・{WIND[asked.setup.jikaze]}家・1巡目として聞いています。
          {asked.setup.jikaze > 0 ? `先に引く${asked.setup.jikaze}人は、それぞれ字牌か老頭牌を1枚ツモ切りした扱いです。` : ''}
        </p>
      )}
      <SituationFields {...sit} />

      <div className="nk-bar">
        <span className="msg">
          {result === 'loading' ? 'Miai が考えています…'
            : sel !== null ? (slots[sel]?.pai ? '正しい牌をタップ' : '空いた場所に入れる牌をタップ')
            : tiles.length < 14 ? `手牌をタップ（あと${14 - tiles.length}枚・最後の1枚がツモ）`
            : !dora || pickDora ? 'ドラ表示牌をタップ' : done ? '牌をタップすると直して聞き直せます' : '準備できました'}
        </span>
        {done ? <button className="primary" onClick={clearAll}>次の手牌へ</button> : <button className="primary" disabled={!full || !dora || !!tooMany || result === 'loading'} onClick={ask}>Miai に聞く</button>}
      </div>
    </div>
  );
}
