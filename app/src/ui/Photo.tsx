// Fill the hand from a photo: find the row, let the player adjust its four corners, read each tile. Nothing leaves the device.
import React from 'react';
import { apply, cutCell, unitToQuad, type Pixels, type Pt, type Quad } from '../photo/geom.ts';
import { locate } from '../photo/locate.ts';
import { loadReader, readRow } from '../photo/net.ts';

export interface PhotoTile { pai: string; p: number; pic: string }
const MAX = 1600;

async function openImage(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    const k = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d', { willReadFrequently: true })!.drawImage(im, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
function picture(rgb: Float32Array, w: number, h: number): string {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!, d = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { d.data[i * 4] = rgb[i * 3]; d.data[i * 4 + 1] = rgb[i * 3 + 1]; d.data[i * 4 + 2] = rgb[i * 3 + 2]; d.data[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0);
  return c.toDataURL('image/jpeg', 0.85);
}

export function PhotoButton({ width, onRead }: { width: number; onRead: (t: PhotoTile[]) => void }) {
  const [src, setSrc] = React.useState<{ url: string; px: Pixels } | null>(null);
  const [quad, setQuad] = React.useState<Quad | null>(null);
  const [count, setCount] = React.useState(14);
  const [busy, setBusy] = React.useState('');
  const [error, setError] = React.useState('');
  const drag = React.useRef<number | null>(null);
  const off = React.useRef<Pt | null>(null);
  const svg = React.useRef<SVGSVGElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const close = () => { setSrc(null); setQuad(null); setError(''); };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(''); setBusy('手牌を探しています…'); await new Promise(r => setTimeout(r, 30));
    try {
      const c = await openImage(f), px: Pixels = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
      const net = await loadReader();
      const best = await locate(net, px);
      const W = c.width, H = c.height;
      setQuad(best ?? [[W * 0.06, H * 0.5], [W * 0.94, H * 0.5], [W * 0.94, H * 0.5 + W * 0.085], [W * 0.06, H * 0.5 + W * 0.085]]);
      setSrc({ url: c.toDataURL('image/jpeg', 0.85), px });
      if (!best) setError('手牌の位置が分かりませんでした。四隅の丸を手牌の角に合わせてください。');
    } catch (e) { setError(`写真を開けませんでした：${String((e as Error)?.message ?? e)}`); }
    setBusy('');
    if (input.current) input.current.value = '';
  };
  const read = async () => {
    if (!src || !quad) return;
    setBusy('読み取っています…'); await new Promise(r => setTimeout(r, 30));
    try {
      const net = await loadReader(), m = unitToQuad(quad), r = readRow(net, src.px, quad, count);
      onRead(r.map((t, i) => ({ ...t, pic: picture(cutCell(src.px, m, i / count, (i + 1) / count, 60, 80), 60, 80) })));
      close();
    } catch (e) { setError(`読み取れませんでした：${String((e as Error)?.message ?? e)}`); }
    setBusy('');
  };
  const strip = React.useMemo(() => {
    if (!src || !quad) return '';
    const w = 616; return picture(cutCell(src.px, unitToQuad(quad), 0, 1, w, 60, 1), w, 60);
  }, [src, quad]);

  const move = (e: React.PointerEvent) => {
    if (drag.current === null || !src || !quad || !svg.current) return;
    const b = svg.current.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width * src.px.width, y = (e.clientY - b.top) / b.height * src.px.height, at = quad[drag.current];
    off.current ??= [at[0] - x, at[1] - y];
    const p: Pt = [Math.min(src.px.width, Math.max(0, x + off.current[0])), Math.min(src.px.height, Math.max(0, y + off.current[1]))];
    setQuad(quad.map((c, i) => (i === drag.current ? p : c)) as Quad);
  };
  const m = quad && unitToQuad(quad), unit = src ? src.px.width / width : 1;
  return (
    <div className={`ph${src ? ' open' : ''}`}>
      <input ref={input} type="file" accept="image/*" hidden onChange={e => void pick(e.target.files?.[0])} />
      {!src && <button className="ph-open" disabled={!!busy} onClick={() => input.current?.click()}>{busy || '写真から入れる'}</button>}
      {src && quad && m && (
        <div className="ph-box">
          <p className="small">緑の枠を手牌にぴったり合わせてください。四隅の丸を動かせます。</p>
          <svg ref={svg} viewBox={`0 0 ${src.px.width} ${src.px.height}`} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            <image href={src.url} width={src.px.width} height={src.px.height} />
            <polygon points={quad.map(p => p.join()).join(' ')} fill="none" stroke="#39ff88" strokeWidth={2 * unit} />
            {Array.from({ length: count - 1 }, (_, i) => { const a = apply(m, (i + 1) / count, 0), b = apply(m, (i + 1) / count, 1); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#39ff88" strokeWidth={unit} />; })}
            {quad.map((p, i) => {
              // The handle sits outside the corner, so the finger does not cover the tile.
              const q: Pt = [p[0] + (i === 0 || i === 3 ? 6 : -6) * unit, p[1] + (i < 2 ? -26 : 26) * unit];
              return <g key={i} className="ph-dot" onPointerDown={e => { e.preventDefault(); drag.current = i; svg.current?.setPointerCapture(e.pointerId); off.current = null; }}>
                <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="#ffd54a" strokeWidth={2 * unit} />
                <circle cx={q[0]} cy={q[1]} r={22 * unit} fill="transparent" /><circle cx={q[0]} cy={q[1]} r={10 * unit} fill="#ffd54a" stroke="#000" strokeWidth={unit} />
              </g>;
            })}
          </svg>
          <div className="ph-strip"><img src={strip} alt="切り出した手牌" />{Array.from({ length: count - 1 }, (_, i) => <i key={i} style={{ left: `${(i + 1) / count * 100}%` }} />)}</div>
          <p className="muted small">上の帯の線が、牌と牌の間に来ていれば大丈夫です。</p>
          <div className="nk-buttons">
            <button className={count === 14 ? 'on' : ''} onClick={() => setCount(14)}>14枚</button>
            <button className={count === 13 ? 'on' : ''} onClick={() => setCount(13)}>13枚（ツモは後で入れる）</button>
          </div>
          <div className="nk-buttons">
            <button onClick={close}>やめる</button>
            <button className="primary" disabled={!!busy} onClick={() => void read()}>{busy || '読み取る'}</button>
          </div>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
