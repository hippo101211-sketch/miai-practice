import React from 'react';
import { AiClient } from '../ai/client.ts';
import type { Answer } from '../ai/protocol.ts';
import { Driver, type Action, type Reveal } from '../game/driver.ts';
import { applyEvents, emptyTable, type TableState } from '../game/table.ts';
import { kindOf, sortTiles, tileJa } from '../game/tiles.ts';
import { Board } from './Board.tsx';
import { Tile } from './Tile.tsx';
import { MeldView } from './Meld.tsx';
import { HintPanel } from './HintPanel.tsx';
import { GameEnd, RevealView } from './Dialogs.tsx';
import { TileCounter } from './TileCounter.tsx';
import { Callout, callsIn, type Call } from './Callout.tsx';
import { unseen } from '../game/count.ts';
import { recordGame, recordHand } from '../game/stats.ts';
import { playSound } from '../game/sound.ts';

export interface Settings { half: boolean; bot: string; hint: boolean; pace: number; autoHint: boolean; noCall: boolean; autoHora: boolean; autoGiri: boolean; openHands: boolean; counter: boolean; sound: boolean; doubleTap: boolean }

const CALLS = new Set(['chi', 'pon', 'daiminkan']);

/** The move the toggles make on their own, or -1 when the player should choose. */
function autoMove(l: Action[], st: Settings): number {
  const hora = l.findIndex(a => a.type === 'hora');
  if (hora >= 0) return st.autoHora ? hora : -1;
  const none = l.findIndex(a => a.type === 'none');
  if (st.noCall && none >= 0 && l.every(a => a.type === 'none' || CALLS.has(a.type))) return none;
  const giri = l.findIndex(a => a.type === 'dahai' && a.tsumogiri);
  if (st.autoGiri && giri >= 0) return giri;
  // After riichi the drawn tile is the only discard.
  if (l.length === 1 && l[0].type === 'dahai') return 0;
  return -1;
}

const NAMES = ['あなた', 'Miai（下家）', 'Miai（対面）', 'Miai（上家）'];

function useWidth() {
  const [w, setW] = React.useState(() => Math.min(document.documentElement.clientWidth, 560));
  React.useEffect(() => { const f = () => setW(Math.min(document.documentElement.clientWidth, 560)); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return w;
}

function label(a: Action): string {
  switch (a.type) {
    case 'reach': return 'リーチ';
    case 'hora': return a.target === a.actor || a.target === undefined ? 'ツモ' : 'ロン';
    case 'pon': return 'ポン';
    case 'chi': return `チー ${((a.consumed as string[]) ?? []).map(tileJa).join('')}`;
    case 'daiminkan': return 'カン';
    case 'ankan': return `暗槓 ${tileJa((a.consumed as string[])[0])}`;
    case 'kakan': return `加槓 ${tileJa(a.pai as string)}`;
    case 'ryukyoku': return '九種九牌';
    case 'none': return 'スキップ';
    default: return a.type;
  }
}

export function GameView({ ai, settings, onSettings, onHome }: { ai: AiClient; settings: Settings; onSettings: (p: Partial<Settings>) => void; onHome: () => void }) {
  const settingsRef = React.useRef(settings);
  settingsRef.current = settings;
  const width = useWidth();
  const [seat] = React.useState(() => Math.floor(Math.random() * 4));
  const [round, setRound] = React.useState(0);
  const [table, setTable] = React.useState<TableState>(() => emptyTable(seat));
  const [legal, setLegal] = React.useState<Action[] | null>(null);
  const [reveal, setReveal] = React.useState<Reveal | null>(null);
  const [end, setEnd] = React.useState<number[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [hintOpen, setHintOpen] = React.useState(settings.autoHint);
  const [hint, setHint] = React.useState<Answer | null | 'loading'>(null);
  const [calls, setCalls] = React.useState<Call[]>([]);
  // With the double-tap setting, the first tap only picks the tile; a second tap on it discards.
  const [picked, setPicked] = React.useState<{ pai: string; drawn: boolean } | null>(null);
  React.useEffect(() => setPicked(null), [legal]);
  const choose = React.useRef<((i: number) => void) | null>(null);
  const next = React.useRef<(() => void) | null>(null);
  const driver = React.useRef<Driver | null>(null);
  const tableRef = React.useRef(table);
  tableRef.current = table;

  React.useEffect(() => {
    const d = new Driver(ai, {
      onEvents: ev => {
        if (settingsRef.current.sound) {
          if (ev.some(e => e.type === 'reach')) playSound('riichi');
          else if (ev.some(e => ['chi', 'pon', 'daiminkan', 'ankan', 'kakan'].includes(e.type))) playSound('call');
          else if (ev.some(e => e.type === 'dahai')) playSound('tile');
        }
        const said = callsIn(ev, seat);
        if (said.length) setCalls(c => [...c, ...said]);
        setTable(t => applyEvents(t, ev));
      },
      onDecision: l => {
        const i = autoMove(l, settingsRef.current);
        if (i >= 0) return new Promise<number>(res => setTimeout(() => res(i), 250));
        return new Promise<number>(res => { choose.current = res; setLegal(l); });
      },
      onReveal: r => new Promise<void>(res => {
        if (d.stopped) { res(); return; }
        recordHand(r, tableRef.current);
        if (settingsRef.current.sound && r.events.some(e => e.type === 'hora')) playSound('win');
        next.current = res; setReveal(r);
      }),
      onGameEnd: s => { if (!d.stopped) recordGame(s, seat); setEnd(s); },
    });
    driver.current = d;
    setTable(emptyTable(seat)); setEnd(null); setReveal(null); setLegal(null); setCalls([]);
    d.run({ seed: Math.floor(Math.random() * 2 ** 31), half: settings.half, human: seat, bot: settings.bot, pace: settings.pace, hint: settings.hint })
      .catch(e => setError(String(e?.message ?? e)));
    return () => { d.stopped = true; choose.current?.(0); next.current?.(); };
  }, [round]);

  // Ask Miai for the hint at each decision while the panel is open.
  React.useEffect(() => {
    if (!legal || !hintOpen || !settings.hint || !driver.current) { setHint(null); return; }
    let live = true;
    setHint('loading');
    driver.current.hint().then(r => { if (live) setHint(r); }).catch(() => { if (live) setHint(null); });
    return () => { live = false; };
  }, [legal, hintOpen]);

  React.useEffect(() => {
    if (!legal) return;
    const i = autoMove(legal, settings);
    if (i >= 0) act(i);
  }, [settings.noCall, settings.autoHora, settings.autoGiri]);

  const act = (i: number) => { const f = choose.current; choose.current = null; setLegal(null); setHint(null); f?.(i); };
  const left = React.useMemo(() => unseen(table), [table]);
  const open = React.useMemo(() => {
    if (!settings.openHands) return null;
    if (reveal) return reveal.hands.map(h => sortTiles(h.hand));
    return driver.current?.hands() ?? null;
  }, [table, reveal, settings.openHands]);
  const hand = table.hand;
  const drawn = table.drawn;
  const discards = (legal ?? []).map((a, i) => ({ a, i })).filter(x => x.a.type === 'dahai');
  const buttons = (legal ?? []).map((a, i) => ({ a, i })).filter(x => x.a.type !== 'dahai');
  const tapTile = (pai: string, isDrawn: boolean) => {
    if (settings.doubleTap && !(picked && picked.pai === pai && picked.drawn === isDrawn)) { setPicked({ pai, drawn: isDrawn }); return; }
    setPicked(null);
    const exact = discards.find(x => x.a.pai === pai && !!x.a.tsumogiri === isDrawn) ?? discards.find(x => x.a.pai === pai);
    if (exact) act(exact.i);
  };
  const canDiscard = (pai: string) => discards.some(x => x.a.pai === pai);
  const best = hint && hint !== 'loading' ? hint.top_k[0]?.mjai : null;
  const bestPai = best && (best.type === 'dahai' || best.type === 'reach_dahai') ? (best.pai as string) : null;
  const tw = Math.floor((width - 16) / 15.2);
  const concealed = drawn ? sortTiles([...hand, drawn]) : hand;

  if (error) return <div className="screen"><p className="error">エラー：{error}</p><button onClick={onHome}>トップへ</button></div>;
  return (
    <div className="game" style={{ width }}>
      <div className="topbar">
        <button className="link" onClick={() => { if (confirm('対局をやめてトップに戻りますか？')) onHome(); }}>← やめる</button>
        <span className="muted small">Miai Mahjong by nanomena</span>
      </div>
      <div className="toggles">
        {[
          { name: '鳴き', on: !settings.noCall, yes: 'あり', no: 'なし', tip: '「なし」にすると、鳴ける場面を自動でスキップします', flip: () => onSettings({ noCall: !settings.noCall }) },
          { name: '和了', on: settings.autoHora, yes: '自動', no: '手動', tip: '「自動」にすると、和了れるときに自動で和了ります', flip: () => onSettings({ autoHora: !settings.autoHora }) },
          { name: 'ツモ切り', on: settings.autoGiri, yes: '自動', no: '手動', tip: '「自動」にすると、ツモった牌をそのまま切ります', flip: () => onSettings({ autoGiri: !settings.autoGiri }) },
          ...(settings.hint ? [{ name: 'ヒント', on: hintOpen, yes: '表示', no: '隠す', tip: 'Miai のおすすめと理由', flip: () => setHintOpen(v => !v) }] : []),
          { name: '残り牌', on: settings.counter, yes: '表示', no: '隠す', tip: '見えていない牌の枚数', flip: () => onSettings({ counter: !settings.counter }) },
          { name: '手牌公開', on: settings.openHands, yes: 'オン', no: 'オフ', tip: '相手の手牌を見せる（検討用）', flip: () => onSettings({ openHands: !settings.openHands }) },
          { name: '2度押し', on: settings.doubleTap, yes: 'オン', no: 'オフ', tip: '「オン」にすると、同じ牌を2回タップしたときだけ切ります', flip: () => onSettings({ doubleTap: !settings.doubleTap }) },
          { name: '音', on: settings.sound, yes: 'オン', no: 'オフ', tip: '牌の音', flip: () => onSettings({ sound: !settings.sound }) },
        ].map(t => (
          <button key={t.name} className={`tg${t.on ? ' on' : ''}`} title={t.tip} aria-pressed={t.on} onClick={t.flip}>
            <small>{t.name}</small><b>{t.on ? t.yes : t.no}</b>
          </button>
        ))}
      </div>
      <div className="board-wrap">
        <Board s={table} size={width} open={open} />
        <Callout calls={calls} onDone={() => setCalls(c => c.slice(1))} />
      </div>
      <div className="legend"><span className="sw giri" />ツモ切り　<span className="sw" />手出し　<span className="sw called" />鳴かれた牌</div>
      <div className="me-row">
        <span className="me-melds">
          {table.melds[seat].map((m, i) => <MeldView key={i} m={m} owner={seat} w={Math.floor(tw * 0.8)} />)}
        </span>
      </div>
      <div className="hand" style={{ paddingLeft: Math.max(2, Math.floor((width - 14 * tw - 22) / 2)) }}>
        {hand.map((t, i) => <Tile key={`${i}${t}`} pai={t} w={tw} dim={!!legal && discards.length > 0 && !canDiscard(t)} onClick={legal && canDiscard(t) ? () => tapTile(t, false) : undefined} lift={bestPai !== null && kindOf(bestPai) === kindOf(t) && bestPai === t} picked={!!picked && !picked.drawn && picked.pai === t && hand.indexOf(t) === i} />)}
        {drawn && <span className="gap" />}
        {drawn && <Tile pai={drawn} w={tw} dim={!!legal && discards.length > 0 && !canDiscard(drawn)} onClick={legal && canDiscard(drawn) ? () => tapTile(drawn, true) : undefined} lift={bestPai === drawn} picked={!!picked && picked.drawn} />}
      </div>
      <div className="actions">
        {buttons.map(({ a, i }) => <button key={i} className={a.type === 'none' ? 'skip' : 'act'} onClick={() => act(i)}>{label(a)}</button>)}
        {legal && discards.length > 0 && buttons.length === 0 && <span className="muted small">{settings.doubleTap ? (picked ? `もう一度タップで${tileJa(picked.pai)}を切る` : '切る牌を2回タップ') : '切る牌をタップ'}</span>}
        {!legal && !reveal && !end && <span className="muted small">Miai が考えています…</span>}
      </div>
      {settings.counter && <TileCounter left={left} width={width} />}
      {hintOpen && legal && <HintPanel left={left} result={hint} events={table.events} seat={seat} hand={concealed} bot={settings.bot} east={!settings.half} onClose={() => setHintOpen(false)} />}
      {reveal && <RevealView r={reveal} seat={seat} names={NAMES} oya={table.oya} onNext={() => { const f = next.current; next.current = null; setReveal(null); f?.(); }} />}
      {end && <GameEnd scores={end} seat={seat} names={NAMES} onAgain={() => setRound(r => r + 1)} onHome={onHome} />}
    </div>
  );
}
