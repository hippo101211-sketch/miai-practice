/// <reference lib="webworker" />
// One model, many Miai sessions (one per seat). Adapted from Mikiri's web worker (MIT, (c) 2026 nanomena).
import { parseMikiriPackage } from '../mikiri/safetensors.ts';
import { WebGpuMikiriBackend, type MikiriComputeBackend, type MikiriComputeRing } from '../mikiri/webgpu_backend.ts';
import type { AiRequest, AiResponse, MjaiEvent, StepAnalysisResult } from './protocol.ts';

interface Wasm {
  _malloc(n: number): number; _free(p: number): void; _mikiri_last_error(): number;
  _mikiri_model_load_bytes(p: number, n: number): number;
  _mikiri_session_create_v2(model: number, seat: number, eastOnly: number, bot: number, topK: number): number;
  _mikiri_session_destroy(s: number): void; _mikiri_session_reset_hand(s: number): void;
  _mikiri_session_feed_json(s: number, json: number, outcome: number): number;
  _mikiri_session_probe_json(s: number, json: number, outcome: number): number;
  _mikiri_session_apply_and_project(s: number, json: number, cells: number, mask: number, emit: number, reset: number): number;
  _mikiri_session_consume_pending_riichi_json(s: number, json: number, frames: number): number;
  _mikiri_session_format_external_result_json(s: number, logits: number, probs: number, mask: number, frames: number, live: number, probe: number, oa: number, td: number, v: number, t: number): number;
  UTF8ToString(p: number): string; stringToUTF8(s: string, p: number, n: number): void; lengthBytesUTF8(s: string): number;
  HEAPU8: Uint8Array; HEAP16: Int16Array; HEAP32: Int32Array; HEAPF32: Float32Array;
}

let wasm: Wasm | null = null;
let model = 0;
let compute: MikiriComputeBackend | null = null;
let actor: { keys: number; slots: number; actions: number } | null = null;
let backend = 'wasm';
const sessions = new Map<string, { ptr: number; ring: MikiriComputeRing | null }>();

const post = (m: AiResponse) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);
const lastError = () => { const p = wasm!._mikiri_last_error(); return p ? wasm!.UTF8ToString(p) : 'mikiri error'; };
function cstr<T>(s: string, f: (p: number) => T): T {
  const n = wasm!.lengthBytesUTF8(s) + 1, p = wasm!._malloc(n);
  wasm!.stringToUTF8(s, p, n);
  try { return f(p); } finally { wasm!._free(p); }
}

async function fetchModel(url: string, id: number): Promise<Uint8Array> {
  const cache = 'caches' in self ? await caches.open('miai-model-v1') : null;
  const hit = cache ? await cache.match(url) : undefined;
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const resp = await fetch(url);
  if (!resp.ok || !resp.body) throw new Error(`model download failed (${resp.status})`);
  const total = Number(resp.headers.get('content-length')) || null;
  const reader = resp.body.getReader();
  const parts: Uint8Array[] = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    post({ id, progress: [got, total] });
  }
  const out = new Uint8Array(got); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  if (cache) await cache.put(url, new Response(out, { headers: { 'content-type': 'application/octet-stream' } }));
  return out;
}

async function init(id: number, r: Extract<AiRequest, { kind: 'init' }>) {
  const bytes = await fetchModel(r.modelUrl, id);
  const pkg = parseMikiriPackage(bytes);
  actor = pkg.manifest.actor;
  const factory = (await import(/* @vite-ignore */ r.wasmUrl)).default as () => Promise<Wasm>;
  wasm = await factory();
  const p = wasm._malloc(bytes.length);
  wasm.HEAPU8.set(bytes, p);
  model = wasm._mikiri_model_load_bytes(p, bytes.length);
  wasm._free(p);
  if (!model) throw new Error(lastError());
  if (r.backend === 'auto' && (await WebGpuMikiriBackend.isSupported())) {
    try {
      const wgsl = await (await fetch(r.wgslUrl)).text();
      compute = await WebGpuMikiriBackend.create(pkg, wgsl);
      backend = 'webgpu';
    } catch (e) {
      compute = null; backend = 'wasm';
      console.warn('WebGPU unavailable, using WebAssembly', e);
    }
  }
  return { backend };
}

function feedGpu(s: { ptr: number; ring: MikiriComputeRing }, events: MjaiEvent[]): Promise<StepAnalysisResult> | StepAnalysisResult {
  return (async () => {
    const w = wasm!, a = actor!, cellElems = a.keys * a.slots;
    const cells = w._malloc(cellElems * 2), mask = w._malloc(a.actions), emit = w._malloc(4), reset = w._malloc(4);
    let lastOut: Awaited<ReturnType<MikiriComputeBackend['advance']>> | null = null;
    let lastMask: Uint8Array | null = null; let consumed = 0;
    try {
      for (let i = 0; i < events.length; i++) {
        const ev = JSON.stringify(events[i]);
        const pend = cstr(ev, p => { const o = w._mikiri_session_consume_pending_riichi_json(s.ptr, p, consumed); if (!o) throw new Error(lastError()); return w.UTF8ToString(o); });
        if (pend.length) { if (i + 1 === events.length) return JSON.parse(pend) as StepAnalysisResult; continue; }
        const rc = cstr(ev, p => w._mikiri_session_apply_and_project(s.ptr, p, cells, mask, emit, reset));
        if (rc !== 0) throw new Error(lastError());
        if (w.HEAP32[reset >> 2] !== 0) { s.ring.reset(); lastOut = null; lastMask = null; }
        if (w.HEAP32[emit >> 2] !== 0) {
          const c = w.HEAP16.slice(cells >> 1, (cells >> 1) + cellElems);
          const m = w.HEAPU8.slice(mask, mask + a.actions);
          lastOut = await compute!.advance(s.ring, c, m, 1, false);
          lastMask = m; consumed++;
        }
      }
    } finally { w._free(cells); w._free(mask); w._free(emit); w._free(reset); }
    if (!lastOut || !lastMask) return { acted: false, frames_consumed: consumed, chosen_action: -1, reply: null, top_k: [] } as StepAnalysisResult;
    const lp = w._malloc(lastOut.logits.byteLength), pp = w._malloc(lastOut.probabilities.byteLength), mp = w._malloc(lastMask.byteLength);
    try {
      w.HEAPF32.set(lastOut.logits, lp >> 2); w.HEAPF32.set(lastOut.probabilities, pp >> 2); w.HEAPU8.set(lastMask, mp);
      const o = w._mikiri_session_format_external_result_json(s.ptr, lp, pp, mp, consumed, 1, 0, 0, 0, 0, 0);
      if (!o) throw new Error(lastError());
      return JSON.parse(w.UTF8ToString(o)) as StepAnalysisResult;
    } finally { w._free(lp); w._free(pp); w._free(mp); }
  })();
}

async function handle(id: number, r: AiRequest): Promise<unknown> {
  switch (r.kind) {
    case 'init': return init(id, r);
    case 'open': {
      const old = sessions.get(r.key);
      if (old) { wasm!._mikiri_session_destroy(old.ptr); old.ring?.destroy(); }
      const ptr = cstr(r.bot, b => wasm!._mikiri_session_create_v2(model, r.seat, r.east ? 1 : 0, b, r.topK));
      if (!ptr) throw new Error(lastError());
      sessions.set(r.key, { ptr, ring: compute ? compute.createRing() : null });
      return null;
    }
    case 'reset': {
      const s = sessions.get(r.key)!;
      wasm!._mikiri_session_reset_hand(s.ptr); s.ring?.reset();
      return null;
    }
    case 'close': {
      const s = sessions.get(r.key);
      if (s) { wasm!._mikiri_session_destroy(s.ptr); s.ring?.destroy(); sessions.delete(r.key); }
      return null;
    }
    case 'feed': {
      const s = sessions.get(r.key)!;
      if (s.ring) return feedGpu(s as { ptr: number; ring: MikiriComputeRing }, r.events);
      return cstr(JSON.stringify(r.events), p => { const o = wasm!._mikiri_session_feed_json(s.ptr, p, r.withOutcome ? 1 : 0); if (!o) throw new Error(lastError()); return JSON.parse(wasm!.UTF8ToString(o)); });
    }
    case 'probe': {
      const s = sessions.get(r.key)!;
      return cstr(JSON.stringify(r.events), p => { const o = wasm!._mikiri_session_probe_json(s.ptr, p, 0); if (!o) throw new Error(lastError()); return JSON.parse(wasm!.UTF8ToString(o)); });
    }
  }
}

let queue: Promise<void> = Promise.resolve();
self.onmessage = (ev: MessageEvent<AiRequest & { id: number }>) => {
  const { id, ...req } = ev.data;
  queue = queue.then(async () => {
    try { post({ id, ok: true, result: await handle(id, req as AiRequest) }); }
    catch (e) { post({ id, ok: false, error: e instanceof Error ? e.message : String(e) }); }
  });
};
