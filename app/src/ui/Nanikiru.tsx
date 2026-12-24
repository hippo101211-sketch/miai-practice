// What-to-discard practice: the player sets up a hand, Miai picks the discard and the hint panel explains it.
import React from 'react';
import type { AiClient } from '../ai/client.ts';
import type { MjaiEvent, StepAnalysisResult } from '../ai/protocol.ts';
import { applyEvents, emptyTable } from '../game/table.ts';
import { unseen, KINDS } from '../game/count.ts';
import { kindOf, sortTiles, tileJa, WIND } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';
import { HintPanel } from './HintPanel.tsx';
import { PhotoButton, type PhotoTile } from './Photo.tsx';
import { ValuePanel } from './ValuePanel.tsx';
import { SituationFields, useSituation, seatOf, scoresBySeat, type Setup } from './Situation.tsx';

const WINDS = ['E', 'S', 'W', 'N'];
export const ROWS = [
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
  const [tiles, setTiles] = React.useState<string[]>([]);
  const [dora, setDora] = React.useState<string | null>(null);
  const [pickDora, setPickDora] = React.useState(false);
  const [doraRandom, setDoraRandom] = React.useState(false);
  /** The hand tile waiting to be replaced (index in `tiles`), and the photo cut for each tile while the hand came from a photo. */
  const [sel, setSel] = React.useState<number | null>(null);
  const [pics, setPics] = React.useState<{ pic: string; sure: boolean }[] | null>(null);
  const [note, setNote] = React.useState('');
  const sit = useSituation(() => clearResult());
  const { setup, rc, rule } = sit;
  const [text, setText] = React.useState('');
  const [textErr, setTextErr] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<StepAnalysisResult | null | 'loading'>(null);
  const [asked, setAsked] = React.useState<{ events: MjaiEvent[]; hand: string[]; seat: number; setup: Setup } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const width = Math.min(document.documentElement.clientWidth, 560);
  const resRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { if (result && result !== 'loading') { const t = setTimeout(() => resRef.current?.scrollIntoView({ block: 'start' }), 80); return () => clearTimeout(t); } }, [result]);

  const all = dora ? [...tiles, dora] : tiles;
  const clearResult = () => { setResult(null); setAsked(null); setError(null); };
  const tap = (t: string) => {
    if (pickDora) { if (dora === t || canAdd(tiles, t)) { setDora(t); setDoraRandom(false); setPickDora(false); clearResult(); } return; }
    if (sel !== null) { replace(t); return; }
    if (tiles.length >= 14 || !canAdd(all, t)) return;
    const next = [...tiles, t];
    setTiles(next); setPics(pics ? [...pics, { pic: '', sure: true }] : null); clearResult();
    // The fourteenth tile is the draw; the dora indicator comes next.
    if (next.length === 14 && !dora) setPickDora(true);
  };
  const undoOne = () => { if (tiles.length) { setTiles(tiles.slice(0, -1)); setPics(pics?.slice(0, tiles.length - 1) ?? null); setSel(null); clearResult(); } };
  const remove = (i: number) => { setTiles(tiles.filter((_, j) => j !== i)); setPics(pics?.filter((_, j) => j !== i) ?? null); setSel(null); clearResult(); };
  const others = sel === null ? all : [...tiles.filter((_, j) => j !== sel), ...(dora ? [dora] : [])];
  const replace = (t: string) => {
    if (sel === null || !canAdd(others, t)) return;
    setTiles(tiles.map((x, j) => (j === sel ? t : x)));
    setPics(pics?.map((x, j) => (j === sel ? { ...x, sure: true } : x)) ?? null);
    setSel(null); clearResult();
  };
  const fromPhoto = (read: PhotoTile[]) => {
    const h: string[] = [], info: { pic: string; sure: boolean }[] = [];
    let twoReds = false;
    for (const t of read) {
      let pai = t.pai, sure = t.p >= 0.6;
      if (pai.endsWith('r') && h.includes(pai)) { pai = pai.slice(0, 2); twoReds = true; }
      if (count(h, pai) >= 4) sure = false;
      h.push(pai); info.push({ pic: t.pic, sure });
    }
    // The dora is not read from the photo: put any tile there and let the player change it.
    const free = KINDS.filter(k => count(h, k) < 4);
    setTiles(h); setPics(info); setSel(null); setTextErr(null);
    setDora(free[Math.floor(Math.random() * free.length)]); setDoraRandom(true); setPickDora(false);
    setNote(twoReds ? '赤5が2枚ありましたが、このアプリでは1枚までなので、もう1枚は普通の5にしました。' : '');
    clearResult();
  };
  const tooMany = tiles.find((t, i) => count(tiles.slice(0, i), t) >= 4);
  const loadText = () => {
    const h = parseHand(text);
    if (!h || h.length !== 14) { setTextErr('14枚ちょうどを「123m456p789s1122z」の形で入れてください（0＝赤5、z＝東南西北白發中）。'); return; }
    const ok = h.every((t, i) => canAdd(h.slice(0, i), t));
    if (!ok) { setTextErr('同じ牌が5枚以上（赤5は1枚まで）になっています。'); return; }
    setTextErr(null); setTiles(h); setPics(null); setSel(null); setNote(''); if (dora && !canAdd(h, dora)) setDora(null); clearResult();
  };
  const random = () => { const d = randomDeal(); setTiles(d.hand); setPics(null); setSel(null); setNote(''); setDora(d.dora); setDoraRandom(false); setTextErr(null); clearResult(); };

  const ask = async () => {
    if (tiles.length !== 14 || !dora || tooMany) return;
    setSel(null);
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

      <PhotoButton width={width} onRead={fromPhoto} />

      <div className="nk-hand">
        {shown.map((t, i) => {
          const nth = shown.slice(0, i).filter(x => x === t).length;
          const isDrawn = tiles.length === 14 && i === 13, at = isDrawn ? 13 : indexOf(t, nth);
          return <React.Fragment key={`${i}${t}`}>
            {isDrawn && <span className="gap" />}
            <span className={`nk-one${pics && !pics[at]?.sure ? ' unsure' : ''}`}>
              <Tile pai={t} w={hw} picked={sel === at} lift={sel === null && bestPai !== null && bestPai === t && (isDrawn ? best?.tsumogiri !== false : true)} onClick={() => { if (sel === at) remove(at); else { setSel(at); setPickDora(false); } }} />
              {pics && (pics[at]?.pic ? <img src={pics[at].pic} alt="写真の牌" style={{ width: hw }} onClick={() => { setSel(at); setPickDora(false); }} /> : <span style={{ width: hw }} />)}
            </span>
          </React.Fragment>;
        })}
        {tiles.length < 14 && Array.from({ length: 14 - tiles.length }, (_, i) => <span key={`e${i}`} className="nk-slot" style={{ width: hw, height: Math.round(hw * 1.36) }} />)}
      </div>

      <div className="nk-opts">
        <button className={`nk-dora${pickDora ? ' on' : ''}`} onClick={() => { setPickDora(v => !v); setSel(null); }}>
          ドラ表示 {dora ? <Tile pai={dora} w={18} /> : <span className="muted">未選択</span>}{doraRandom && <span className="nk-warn">ランダム・押して変更</span>}
        </button>
        <span className="muted small">{sel !== null ? '下から正しい牌を選ぶ（同じ牌をもう一度押すと外す）' : '手牌の牌をタップすると入れ替えられます'}</span>
      </div>
      {pics && <p className="nk-note small">{pics.some(x => !x.sure) ? <span className="nk-warn">黄色の牌は自信がありません。下の写真と見比べてください。</span> : '牌の下が写真です。違っていたら、その牌をタップして直せます。'}</p>}
      {note && <p className="nk-note small nk-warn">{note}</p>}
      {tooMany && <p className="nk-note small nk-warn">{tileJa(tooMany)}が5枚以上あります。違う牌を直してください。</p>}

      <div className={`nk-palette${pickDora || sel !== null ? ' dora' : ''}`}>
        {ROWS.map((row, r) => (
          <div key={r} className="nk-row">
            {row.map(t => {
              const rest = t.endsWith('r') ? (all.includes(t) ? 0 : Math.min(1, 4 - count(all, t))) : 4 - count(all, t);
              const off = !pickDora && (sel !== null ? !canAdd(others, t) : tiles.length >= 14 || !canAdd(all, t));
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
        <button onClick={() => { setTiles([]); setPics(null); setSel(null); setNote(''); setDora(null); setDoraRandom(false); clearResult(); }}>全部消す</button>
        <button onClick={random}>ランダム</button>
      </div>
      {error && <p className="error small">Miai に聞けませんでした：{error}</p>}

      <SituationFields {...sit} />

      <details className="nk-sit">
        <summary>文字で入力（キーボード向け）</summary>
        <div className="nk-text">
          <input value={text} onChange={e => setText(e.target.value)} placeholder="例：123m406p789s1122z" inputMode="text" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <button onClick={loadText}>反映</button>
        </div>
        <p className="muted small">0＝赤5、z の 1〜7＝東南西北白發中。</p>
        {textErr && <p className="error small">{textErr}</p>}
      </details>

      <div ref={resRef} />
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
      <div className="nk-bar">
        <span className="msg">
          {result === 'loading' ? 'Miai が考えています…'
            : sel !== null ? '正しい牌をタップ'
            : tiles.length < 14 ? `手牌をタップ（あと${14 - tiles.length}枚・最後の1枚がツモ）`
            : !dora || pickDora ? 'ドラ表示牌をタップ' : '準備できました'}
        </span>
        <button className="primary" disabled={tiles.length !== 14 || !dora || !!tooMany || result === 'loading'} onClick={ask}>Miai に聞く</button>
      </div>
    </div>
  );
}
