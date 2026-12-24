// The tile reader: a small network trained for this app, run in plain JavaScript.
import { cutCell, unitToQuad, type Pixels, type Quad } from './geom.ts';

export const CW = 64, CH = 80;
interface Layer { name: string; shape: number[]; at: number; scale: number }
export interface Reader { classes: string[]; layers: Record<string, { shape: number[]; v: Float32Array }> }

export function unpack(meta: { classes: string[]; layers: Layer[] }, buf: ArrayBuffer): Reader {
  const layers: Reader['layers'] = {};
  for (const l of meta.layers) {
    const q = new Int16Array(buf, l.at * 2, l.shape.reduce((a, b) => a * b, 1));
    layers[l.name] = { shape: l.shape, v: Float32Array.from(q, x => x * l.scale) };
  }
  return { classes: meta.classes, layers };
}

/** 3×3 convolution with padding 1, ReLU and 2×2 max pooling; planes are channel first. */
function block(x: Float32Array, ci: number, w: number, h: number, k: Float32Array, bias: Float32Array): Float32Array {
  const co = bias.length, w2 = w >> 1, h2 = h >> 1, W = w + 2;
  const pad = new Float32Array(ci * W * (h + 2));
  for (let c = 0; c < ci; c++) for (let y = 0; y < h; y++) pad.set(x.subarray((c * h + y) * w, (c * h + y + 1) * w), (c * (h + 2) + y + 1) * W + 1);
  const out = new Float32Array(co * w2 * h2), acc = new Float32Array(w * h);
  for (let o = 0; o < co; o++) {
    acc.fill(bias[o]);
    for (let c = 0; c < ci; c++) {
      const p = (o * ci + c) * 9, base = c * (h + 2) * W;
      const a = k[p], b = k[p + 1], d = k[p + 2], e = k[p + 3], f = k[p + 4], g = k[p + 5], i = k[p + 6], j = k[p + 7], l = k[p + 8];
      for (let y = 0; y < h; y++) {
        const r0 = base + y * W, r1 = r0 + W, r2 = r1 + W, at = y * w;
        for (let s = 0; s < w; s++) {
          acc[at + s] += pad[r0 + s] * a + pad[r0 + s + 1] * b + pad[r0 + s + 2] * d
            + pad[r1 + s] * e + pad[r1 + s + 1] * f + pad[r1 + s + 2] * g
            + pad[r2 + s] * i + pad[r2 + s + 1] * j + pad[r2 + s + 2] * l;
        }
      }
    }
    for (let y = 0; y < h2; y++) for (let s = 0; s < w2; s++) {
      const q = 2 * y * w + 2 * s;
      out[(o * h2 + y) * w2 + s] = Math.max(0, acc[q], acc[q + 1], acc[q + w], acc[q + w + 1]);
    }
  }
  return out;
}

/** RGB cell (0–255) -> planes, scaled by the cell's own paper white. Same steps as norm() in training. */
function planes(rgb: Float32Array): Float32Array {
  const n = CW * CH, out = new Float32Array(3 * n);
  for (let c = 0; c < 3; c++) {
    const src = 2 - c, s: number[] = [];                        // trained on BGR
    for (let i = 0; i < n; i += 3) s.push(rgb[i * 3 + src]);
    s.sort((a, b) => a - b);
    const white = Math.max(40, s[Math.floor(0.85 * (s.length - 1))]);
    for (let i = 0; i < n; i++) out[c * n + i] = Math.min(1.3, rgb[i * 3 + src] / white) - 0.8;
  }
  return out;
}

export function classify(net: Reader, rgb: Float32Array): Float32Array {
  let x = planes(rgb), w = CW, h = CH, c = 3;
  for (let i = 0; net.layers[`k${i}`]; i++) {
    x = block(x, c, w, h, net.layers[`k${i}`].v, net.layers[`b${i}`].v);
    c = net.layers[`b${i}`].v.length; w >>= 1; h >>= 1;
  }
  const { v } = net.layers.fc, b = net.layers.fb.v, n = x.length, o = new Float32Array(b.length);
  let max = -Infinity;
  for (let i = 0; i < o.length; i++) { let s = b[i]; for (let j = 0; j < n; j++) s += v[i * n + j] * x[j]; o[i] = s; if (s > max) max = s; }
  let sum = 0;
  for (let i = 0; i < o.length; i++) sum += o[i] = Math.exp(o[i] - max);
  for (let i = 0; i < o.length; i++) o[i] /= sum;
  return o;
}

/** Left, right, top and bottom of each cut, as parts of the cell. */
const CUTS = [[0, 1, 0, 1], [0, 1, 0.15, 1], [0, 1, 0.28, 1], [0.05, 1.05, 0.15, 1], [-0.05, 0.95, 0.15, 1], [-0.04, 1.04, -0.05, 1.05]];
export interface Read { pai: string; p: number }
/** Read `count` tiles in the framed row; slightly different cuts vote, so a rough frame still works. */
export const readRow = (net: Reader, img: Pixels, q: Quad, count: number) => readCells(net, img, q, count, Array.from({ length: count }, (_, i) => i));
export function readCells(net: Reader, img: Pixels, q: Quad, count: number, cells: number[], quick = false): Read[] {
  const m = unitToQuad(q), out: Read[] = [], step = 1 / count;
  for (const i of cells) {
    const sum = new Float32Array(net.classes.length);
    const cuts = quick ? CUTS.slice(0, 1) : CUTS;
    for (const [a, b, v0, v1] of cuts) {
      const p = classify(net, cutCell(img, m, (i + a) * step, (i + b) * step, CW, CH, 2, v0, v1));
      for (let k = 0; k < p.length; k++) sum[k] += p[k] / cuts.length;
    }
    let best = 0;
    for (let k = 1; k < sum.length; k++) if (sum[k] > sum[best]) best = k;
    out.push({ pai: net.classes[best], p: sum[best] });
  }
  return out;
}

let loading: Promise<Reader> | null = null;
export function loadReader(): Promise<Reader> {
  const base = `${import.meta.env.BASE_URL}photo/`;
  const get = async (f: string) => { const r = await fetch(base + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
  return (loading ??= (async () => unpack(await (await get('tiles.json')).json(), await (await get('tiles.bin')).arrayBuffer()))().catch(e => { loading = null; throw e; }));
}
