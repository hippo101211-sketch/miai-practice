import type { Answer, AiRequest, AiResponse, MjaiEvent, StepAnalysisResult } from './protocol.ts';

class AiWorker {
  private worker = new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' });
  private next = 1;
  private pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void; progress?: (g: number, t: number | null) => void }>();
  load = 0;
  constructor() {
    this.worker.onmessage = (ev: MessageEvent<AiResponse>) => {
      const m = ev.data, p = this.pending.get(m.id);
      if (!p) return;
      if ('progress' in m) { p.progress?.(m.progress[0], m.progress[1]); return; }
      this.pending.delete(m.id);
      if (m.ok) p.ok(m.result); else p.fail(new Error(m.error));
    };
  }
  send<T>(req: AiRequest, progress?: (g: number, t: number | null) => void): Promise<T> {
    const id = this.next++;
    return new Promise<T>((ok, fail) => {
      this.pending.set(id, { ok: ok as (v: unknown) => void, fail, progress });
      this.worker.postMessage({ ...req, id });
    });
  }
  terminate() { this.worker.terminate(); }
}

/** Every option of a decision, not only the likeliest: the expected points are worked out over all of them. */
export const ALL = 80;

/** A pool of Miai workers, each holding the model once; sessions are spread across them. */
export class AiClient {
  private workers: AiWorker[] = [];
  private owner = new Map<string, AiWorker>();
  backend = 'wasm';

  static defaultWorkers(): number {
    const cores = navigator.hardwareConcurrency || 2;
    const mem = (navigator as { deviceMemory?: number }).deviceMemory;
    const byMem = mem === undefined ? 2 : mem >= 6 ? 3 : mem >= 3 ? 2 : 1;
    return Math.max(1, Math.min(3, cores - 1, byMem));
  }

  async init(base: string, progress?: (g: number, t: number | null) => void, backend: 'auto' | 'wasm' = 'wasm', count = AiClient.defaultWorkers()) {
    const abs = (p: string) => new URL(p, new URL(base, location.href)).href;
    const req: AiRequest = { kind: 'init', modelUrl: abs('models/riichi-4p-2612.safetensors'), wasmUrl: abs('mikiri/mikiri.mjs'), wgslUrl: abs('mikiri/mikiri_v1.wgsl'), backend };
    const n = backend === 'auto' ? 1 : count;
    // The first worker downloads (and caches) the model; the others read the cache.
    const first = new AiWorker();
    const r = await first.send<{ backend: string }>(req, progress);
    this.workers = [first];
    const rest = Array.from({ length: n - 1 }, () => new AiWorker());
    await Promise.all(rest.map(w => w.send(req)));
    this.workers.push(...rest);
    this.backend = r.backend;
    return `${r.backend} x${this.workers.length}`;
  }
  async open(key: string, seat: number, bot: string, east = false, topK = 8) {
    const old = this.owner.get(key);
    if (old) { await old.send({ kind: 'close', key }); old.load--; }
    const w = this.workers.reduce((a, b) => (b.load < a.load ? b : a));
    w.load++;
    this.owner.set(key, w);
    return w.send<null>({ kind: 'open', key, seat, bot, topK, east });
  }
  private w(key: string) { const w = this.owner.get(key); if (!w) throw new Error(`no session ${key}`); return w; }
  feed(key: string, events: MjaiEvent[], withOutcome = false) { return this.w(key).send<StepAnalysisResult>({ kind: 'feed', key, events, withOutcome }); }
  /** The full answer at a decision. A session asked this way must be opened with every option (ALL). */
  async ask(key: string, events: MjaiEvent[], progress?: (done: number) => void): Promise<Answer> {
    // A whole hand written down at once: only its last event needs the full figures, and the way there can be shown.
    let rest = events;
    if (progress) for (; rest.length > 1; rest = rest.slice(8)) { if (rest.length <= 9) { await this.feed(key, rest.slice(0, -1)); rest = rest.slice(-1); break; } await this.feed(key, rest.slice(0, 8)); progress(1 - (rest.length - 8) / events.length); }
    const r: Answer = await this.feed(key, rest, true);
    const best = r.top_k[0]?.mjai;
    if (best?.type === 'chi' || best?.type === 'pon') {
      const next = (await this.probe(key, [best])).top_k.find(c => c.mjai?.type === 'dahai');
      r.follow = next ? { pai: next.mjai!.pai as string, prob: next.prob } : null;
    }
    return r;
  }
  probe(key: string, events: MjaiEvent[]) { return this.w(key).send<StepAnalysisResult>({ kind: 'probe', key, events }); }
  reset(key: string) { return this.w(key).send<null>({ kind: 'reset', key }); }
  async closeAll() { for (const [key, w] of this.owner) { await w.send({ kind: 'close', key }); w.load--; } this.owner.clear(); }
}
