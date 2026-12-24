// First guesses of where the hand is: long pale strips in the photo, best first; the tile reader then picks one. The player can always move the corners.
import type { Pixels, Pt, Quad } from './geom.ts';

export function guessQuads(img: Pixels): Quad[] {
  const all: { score: number; q: Quad }[] = [];
  for (const cut of [0.55, 0.65, 0.75, 0.85]) for (const sat of [0.18, 0.32]) all.push(...strips(img, cut, sat));
  all.sort((a, b) => b.score - a.score);
  const out: Quad[] = [];
  const near = (a: Quad, b: Quad) => a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < img.width * 0.012);
  for (const { q } of all) if (!out.some(o => near(o, q))) out.push(q);
  return out.slice(0, 12);
}

function strips(img: Pixels, cut: number, sat: number): { score: number; q: Quad }[] {
  const found: { score: number; q: Quad }[] = [];
  const S = Math.max(1, img.width / 360), w = Math.floor(img.width / S), h = Math.floor(img.height / S);
  const mask = new Uint8Array(w * h), lum: number[] = [];
  const at = (x: number, y: number) => (Math.floor((y + 0.5) * S) * img.width + Math.floor((x + 0.5) * S)) * 4;
  const d = img.data;
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const a = at(x, y); lum.push(Math.max(d[a], d[a + 1], d[a + 2])); }
  lum.sort((a, b) => a - b);
  const bright = lum[Math.floor(lum.length * 0.97)] * cut;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = at(x, y), mx = Math.max(d[a], d[a + 1], d[a + 2]), mn = Math.min(d[a], d[a + 1], d[a + 2]);
    mask[y * w + x] = mx > bright && (mx - mn) / mx < sat ? 1 : 0;
  }
  // Close the thin gaps between neighbouring tiles and the ink on them, sideways only.
  const wide = new Uint8Array(w * h), R = 4;
  for (let y = 0; y < h; y++) {
    let last = -99;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (x - last <= 2 * R) for (let k = last + 1; k < x; k++) wide[y * w + k] = 1; wide[y * w + x] = 1; last = x; }
  }
  const seen = new Int32Array(w * h), stack: number[] = [];
  let id = 0;
  for (let s = 0; s < w * h; s++) {
    if (!wide[s] || seen[s]) continue;
    id++; stack.push(s); seen[s] = id;
    const top = Array(w).fill(1e9), bot = Array(w).fill(-1); let x0 = w, x1 = 0, n = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p / w) | 0;
      n++; if (y < top[x]) top[x] = y; if (y > bot[x]) bot[x] = y; if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (x > 0 && wide[p - 1] && !seen[p - 1]) { seen[p - 1] = id; stack.push(p - 1); }
      if (x < w - 1 && wide[p + 1] && !seen[p + 1]) { seen[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && wide[p - w] && !seen[p - w]) { seen[p - w] = id; stack.push(p - w); }
      if (y < h - 1 && wide[p + w] && !seen[p + w]) { seen[p + w] = id; stack.push(p + w); }
    }
    const len = x1 - x0 + 1;
    if (len < w * 0.35) continue;
    let mid = 0; for (let x = x0; x <= x1; x++) mid += bot[x] - top[x] + 1; mid /= len;
    const ratio = len / mid;                                    // fourteen tiles are 8 to 14 times as long as tall
    if (ratio < 4 || ratio > 45) continue;
    const low = bot[(x0 + x1) >> 1] / h;                        // the player's own hand is nearest the camera
    const score = len / w * (n / (len * mid)) * (0.4 + low) * mid;
    const line = (v: number[], side: 1 | -1) => {
      let pts: Pt[] = []; for (let x = x0 + 3; x <= x1 - 3; x++) pts.push([x, v[x]]);
      let a = 0, b = 0;
      for (let it = 0; it < 12; it++) {
        const n = pts.length, sx = pts.reduce((s, p) => s + p[0], 0) / n, sy = pts.reduce((s, p) => s + p[1], 0) / n;
        const vx = pts.reduce((s, p) => s + (p[0] - sx) ** 2, 0) || 1;
        a = pts.reduce((s, p) => s + (p[0] - sx) * (p[1] - sy), 0) / vx; b = sy - a * sx;
        // Ink and gaps only ever cut into the strip, so drop the points well inside the line.
        const keep = pts.filter(p => (p[1] - (a * p[0] + b)) * side > -1.2 && Math.abs(p[1] - (a * p[0] + b)) < 8);
        if (keep.length < 20 || keep.length === n) break;
        pts = keep;
      }
      return (x: number) => a * x + b;
    };
    const t = line(top, -1), b = line(bot, 1);
    const P = (x: number, y: number): Pt => [Math.min(img.width, Math.max(0, (x + 0.5) * S)), Math.min(img.height, Math.max(0, (y + 0.5) * S))];
    const q: Quad = [P(x0 - 0.5, t(x0) - 0.5), P(x1 + 0.5, t(x1) - 0.5), P(x1 + 0.5, b(x1) + 0.5), P(x0 - 0.5, b(x0) + 0.5)];
    if (ratio <= 24) found.push({ score, q });
    // Seen from above, only the top side may be bright: also try a face of normal height under its upper edge.
    const face = (len / 14) * 1.32, u = t(x0) - 0.5, v = t(x1) - 0.5;
    found.push({ score: score * (ratio > 16 ? 1.5 : 0.7), q: [q[0], q[1], P(x1 + 0.5, v + face), P(x0 - 0.5, u + face)] });
  }
  return found;
}
