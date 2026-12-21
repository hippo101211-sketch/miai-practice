// Self-play check: engine (RiichiEnv wasm) + 4 Miai sessions (Mikiri wasm) on one model.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const W = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/\/$/, '');
const MODEL = process.argv[2];
const SEED = Number(process.argv[3] ?? 1);
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const s = String(u);
  if (s.startsWith('file:')) return new Response(readFileSync(fileURLToPath(s)));
  return realFetch(u, o);
};
const factory = (await import(pathToFileURL(`${W}/vendor/mikiri/bindings/web/dist/mikiri.mjs`).href)).default;
const m = await factory();
const eng = await import(pathToFileURL(`${W}/app/src/engine/mahjong_engine.js`).href);
await eng.default({ module_or_path: readFileSync(`${W}/app/src/engine/mahjong_engine_bg.wasm`) });

const cstr = (s, f) => { const n = m.lengthBytesUTF8(s) + 1, p = m._malloc(n); m.stringToUTF8(s, p, n); try { return f(p); } finally { m._free(p); } };
const err = () => { const p = m._mikiri_last_error(); return p ? m.UTF8ToString(p) : '?'; };
const bytes = readFileSync(MODEL);
const bp = m._malloc(bytes.length); m.HEAPU8.set(bytes, bp);
const model = m._mikiri_model_load_bytes(bp, bytes.length); m._free(bp);
if (!model) throw new Error('model: ' + err());
const sess = [0, 1, 2, 3].map(seat => cstr('B', b => m._mikiri_session_create_v2(model, seat, 0, b, 6)));
if (sess.some(s => !s)) throw new Error('session: ' + err());
const feed = (seat, evs) => cstr(JSON.stringify(evs), p => { const o = m._mikiri_session_feed_json(sess[seat], p, 0); if (!o) throw new Error('feed: ' + err()); return JSON.parse(m.UTF8ToString(o)); });

const norm = a => ['hora','reach','none','ryukyoku'].includes(a.type) ? a.type : JSON.stringify({ t: a.type, p: a.pai ?? null, c: a.consumed ? [...a.consumed].sort() : null });
const g = new eng.Game(SEED, true);
const pending = [[], [], [], []];
const last = [null, null, null, null];
let steps = 0, hands = 0, mism = 0; const t0 = Date.now();
while (!g.done() && steps < Number(process.env.MAXSTEPS ?? 5000)) {
  for (let s = 0; s < 4; s++) {
    const ev = JSON.parse(g.events(s));
    for (const e of ev) if (e.type === 'start_kyoku') { m._mikiri_session_reset_hand(sess[s]); pending[s] = []; }
    pending[s].push(...ev);
  }
  const active = [...g.active()];
  if (!active.length) { console.log('no active seats, not done'); break; }
  const moves = {};
  for (const s of active) {
    const legal = JSON.parse(g.legal(s));
    let r = last[s];
    if (pending[s].length) { r = feed(s, pending[s]); pending[s] = []; last[s] = r; }
    const reply = r?.reply ?? { type: 'none' };
    let idx = legal.findIndex(a => norm(a) === norm(reply));
    if (idx < 0 && reply.type === 'none') idx = legal.findIndex(a => a.type === 'none');
    if (idx < 0) { mism++; console.log('MISMATCH seat', s, JSON.stringify(reply), JSON.stringify(legal)); idx = 0; }
    moves[s] = idx;
  }
  for (const s of active) last[s] = null;
  const e = g.step(JSON.stringify(moves));
  if (e) { console.log('step error', e); break; }
  const rv = g.take_reveal();
  if (rv) { hands++; const r = JSON.parse(rv); console.log('hand', hands, r.events.map(x => x.type).join(','), JSON.stringify(r.wins.map(w => [w.seat, w.han, w.fu, w.yaku]))); }
  steps++; if (steps % 20 === 0) console.log('step', steps, ((Date.now()-t0)/1000).toFixed(1)+'s');
}
console.log({ done: g.done(), steps, hands, mism, scores: [...g.scores()], sec: (Date.now() - t0) / 1000 });
