import React from 'react';
import { AiClient } from '../ai/client.ts';
import { GameView, type Settings } from './GameView.tsx';
import { StatsCard } from './StatsCard.tsx';
import { Nanikiru } from './Nanikiru.tsx';
import { Detail, openShared } from './Detail.tsx';

const KEY = 'mj-settings-v1';
const DEFAULTS: Settings = { half: true, bot: 'C', hint: true, pace: 500, autoHint: false, noCall: false, autoHora: false, autoGiri: false, openHands: false, counter: false, sound: true, doubleTap: true };
// The default style moved from B to C: settings saved before that hold the old default, so they are switched once.
const STYLE_KEY = 'mj-style-default';
// Likewise for the double tap, which is now on by default.
const TAP_KEY = 'mj-tap-default';
const load = (): Settings => {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
  if (localStorage.getItem(STYLE_KEY) !== 'C') {
    if (saved.bot === 'B') { saved.bot = 'C'; localStorage.setItem(KEY, JSON.stringify(saved)); }
    localStorage.setItem(STYLE_KEY, 'C');
  }
  if (localStorage.getItem(TAP_KEY) !== 'on') {
    if (saved.doubleTap === false) { saved.doubleTap = true; localStorage.setItem(KEY, JSON.stringify(saved)); }
    localStorage.setItem(TAP_KEY, 'on');
  }
  return { ...DEFAULTS, ...saved };
};

let shared: AiClient | null = null;

export function App() {
  const [settings, setSettings] = React.useState<Settings>(load);
  const [screen, setScreen] = React.useState<'home' | 'loading' | 'game' | 'nanikiru' | 'detail'>('home');
  const [stats, setStats] = React.useState(false);
  const [progress, setProgress] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const set = (p: Partial<Settings>) => setSettings(s => { const n = { ...s, ...p }; localStorage.setItem(KEY, JSON.stringify(n)); return n; });

  const start = async (to: 'game' | 'nanikiru' | 'detail' = 'game') => {
    setError(null);
    if (shared) { setScreen(to); return; }
    setScreen('loading');
    try {
      const ai = new AiClient();
      await ai.init(import.meta.env.BASE_URL, (g, t) => setProgress(`Miai のモデルを読み込み中… ${(g / 1e6).toFixed(0)} / ${t ? (t / 1e6).toFixed(0) : '約52'} MB`));
      shared = ai;
      setScreen(to);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      setScreen('home');
    }
  };

  // A copied position opens straight into the detailed screen.
  React.useEffect(() => { if (openShared()) void start('detail'); }, []);

  if (screen === 'detail' && shared) return <Detail ai={shared} bot={settings.bot} onHome={() => setScreen('home')} />;
  if (screen === 'nanikiru' && shared) return <Nanikiru ai={shared} bot={settings.bot} onHome={() => setScreen('home')} />;
  if (screen === 'game' && shared) return <GameView ai={shared} settings={settings} onSettings={set} onHome={() => setScreen('home')} />;
  return (
    <div className="screen home">
      <h1>目細麻雀</h1>
      <p className="credit">AI：<a href="https://riichi.miai.moe/" target="_blank" rel="noreferrer">Miai Mahjong by nanomena</a></p>
      <p className="muted">Miai がどう打つか、なぜその手かを確かめながら練習できます。すべてこの端末の中で動きます。</p>
      {screen === 'loading' && <p className="loading">{progress || '準備中…'}<br /><span className="small">初回だけ約52MBをダウンロードします（Wi-Fi 推奨）。2回目からは端末に保存されたものを使います。</span></p>}
      <div className="modes">
        <button className="mode main" disabled={screen === 'loading'} onClick={() => start('game')}><b>対局する</b><small>Miai 3人と打つ。ヒントで最善手と理由を見られる</small></button>
        <button className="mode" disabled={screen === 'loading'} onClick={() => start('nanikiru')}><b>何切る（簡易）</b><small>手牌14枚とドラだけで、すぐ聞く。写真からも入る</small></button>
        <button className="mode" disabled={screen === 'loading'} onClick={() => start('detail')}><b>何切る（詳細）</b><small>捨て牌・鳴き・カン・リーチ・点数まで入れて聞く</small></button>
      </div>
      <div className="opts">
        <label>Miai の打ち方
          <select value={settings.bot} onChange={e => set({ bot: e.target.value })}>
            <option value="A">A：トップ狙い</option><option value="B">B：バランス</option><option value="C">C：ラス回避</option>
          </select>
        </label>
      </div>
      <details className="game-opts">
        <summary>対局の設定 <span className="muted small">{settings.half ? '半荘' : '東風'}・ヒント{settings.hint ? (settings.autoHint ? '毎回' : 'ボタン') : 'なし'}・{settings.pace === 0 ? '最速' : settings.pace === 500 ? 'ふつう' : 'ゆっくり'}</span></summary>
        <div className="opts">
          <label>対局の長さ
            <select value={settings.half ? 'half' : 'east'} onChange={e => set({ half: e.target.value === 'half' })}>
              <option value="half">東南戦（半荘）</option><option value="east">東風戦</option>
            </select>
          </label>
          <label>ヒント
            <select value={settings.hint ? (settings.autoHint ? 'auto' : 'on') : 'off'} onChange={e => set({ hint: e.target.value !== 'off', autoHint: e.target.value === 'auto' })}>
              <option value="on">使う（ボタンで表示）</option><option value="auto">毎回表示</option><option value="off">使わない（少し軽くなる）</option>
            </select>
          </label>
          <label>AI の打牌の速さ
            <select value={settings.pace} onChange={e => set({ pace: Number(e.target.value) })}>
              <option value={0}>最速</option><option value={500}>ふつう</option><option value={1000}>ゆっくり</option>
            </select>
          </label>
        </div>
      </details>
      <button className="link stats-link" onClick={() => setStats(true)}>成績を見る →</button>
      {stats && <StatsCard onClose={() => setStats(false)} />}
      {error && <p className="error">読み込めませんでした：{error}</p>}
      <p className="muted small">ルール：天鳳ルール（赤ドラ3枚・喰いタンあり）。Miai の作者の希望により、オンライン対局中のリアルタイム補助には使わないでください。</p>
      <p className="muted small"><a href="./credits.html">クレジットとライセンス</a></p>
    </div>
  );
}
