import { AiClient } from './ai/client.ts';
import { Driver } from './game/driver.ts';

export async function bench(out: (s: string) => void) {
  const q = new URLSearchParams(location.search);
  const ai = new AiClient();
  const t0 = performance.now();
  const b = await ai.init('./', undefined, q.get('backend') === 'auto' ? 'auto' : 'wasm', Number(q.get('workers') ?? AiClient.defaultWorkers()));
  out(`backend ${b}, ready in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  let discards = 0; const t1 = performance.now();
  const d = new Driver(ai, {
    onEvents: e => { discards += e.filter(x => x.type === 'dahai').length; },
    onDecision: async l => { const i = l.map(a => a.type).lastIndexOf('dahai'); return i >= 0 ? i : l.findIndex(a => a.type === 'none') >= 0 ? l.findIndex(a => a.type === 'none') : 0; },
    onReveal: async r => { out(`hand end ${r.events.map(e => e.type).join(',')} | ${discards} discards, ${((performance.now() - t1) / discards).toFixed(0)} ms/discard`); },
    onGameEnd: s => out(`game end ${s.join(' ')}`),
  });
  setTimeout(() => { d.stopped = true; out(`stopped: ${discards} discards in ${((performance.now() - t1) / 1000).toFixed(0)}s = ${((performance.now() - t1) / discards).toFixed(0)} ms/discard`); }, Number(q.get('secs') ?? 60) * 1000);
  await d.run({ seed: 7, half: false, human: 0, bot: 'B', pace: 0, hint: false });
}
