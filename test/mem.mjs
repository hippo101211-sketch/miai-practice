import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const W = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/\/$/, '');
const rf = globalThis.fetch; globalThis.fetch = async (u, o) => String(u).startsWith('file:') ? new Response(readFileSync(fileURLToPath(String(u)))) : rf(u, o);
const r0 = process.memoryUsage().rss;
const m = await (await import(pathToFileURL(`${W}/vendor/mikiri/bindings/web/dist/mikiri.mjs`).href)).default();
const bytes = readFileSync(process.argv[2]);
const bp = m._malloc(bytes.length); m.HEAPU8.set(bytes, bp); const model = m._mikiri_model_load_bytes(bp, bytes.length); m._free(bp);
console.log('wasm heap MB', (m.HEAPU8.length/1e6).toFixed(0), 'rss delta MB', ((process.memoryUsage().rss - r0)/1e6).toFixed(0));
