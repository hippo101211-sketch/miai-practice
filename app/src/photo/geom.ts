// Straightening a row of tiles in a photo: four corners -> equal cells.
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
export type Pt = [number, number];
/** Top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

/** The map from the unit square to the quad, as 8 coefficients. */
export function unitToQuad(q: Quad): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}
export function apply(m: number[], u: number, v: number): Pt {
  const d = m[6] * u + m[7] * v + 1;
  return [(m[0] * u + m[1] * v + m[2]) / d, (m[3] * u + m[4] * v + m[5]) / d];
}

/** One cell of the row (u0–u1 of its length) as w×h RGB, averaging a small grid of samples for each pixel. */
export function cutCell(img: Pixels, m: number[], u0: number, u1: number, w: number, h: number, ss = 2, v0 = 0, v1 = 1): Float32Array {
  const out = new Float32Array(w * h * 3), W = img.width, H = img.height, d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const [px, py] = apply(m, u0 + ((x + (i + 0.5) / ss) / w) * (u1 - u0), v0 + ((y + (j + 0.5) / ss) / h) * (v1 - v0));
      const cx = Math.min(W - 1.001, Math.max(0, px - 0.5)), cy = Math.min(H - 1.001, Math.max(0, py - 0.5));
      const ix = cx | 0, iy = cy | 0, fx = cx - ix, fy = cy - iy, a = (iy * W + ix) * 4, c = a + W * 4;
      const k0 = (1 - fx) * (1 - fy), k1 = fx * (1 - fy), k2 = (1 - fx) * fy, k3 = fx * fy;
      r += d[a] * k0 + d[a + 4] * k1 + d[c] * k2 + d[c + 4] * k3;
      g += d[a + 1] * k0 + d[a + 5] * k1 + d[c + 1] * k2 + d[c + 5] * k3;
      b += d[a + 2] * k0 + d[a + 6] * k1 + d[c + 2] * k2 + d[c + 6] * k3;
    }
    const o = (y * w + x) * 3, n = ss * ss;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return out;
}
