// The editable hand: tap a tile to choose it, slide a tile to move it. The fourteenth place is the draw.
import React from 'react';
import { sortTiles } from '../game/tiles.ts';
import { Tile } from './Tile.tsx';

/** One place in the hand. An emptied place keeps its position and its photo until another tile is put there. */
export interface Slot { id: number; pai: string | null; pic: string; sure: boolean }
let nextId = 1;
export const slotOf = (pai: string | null, pic = '', sure = true): Slot => ({ id: nextId++, pai, pic, sure });

const neat = (s: Slot[]) => s.every(x => x.pai) && sortTiles(s.map(x => x.pai!)).join() === s.map(x => x.pai).join();
export function sortSlots(s: Slot[]): Slot[] {
  const rest = [...s];
  return sortTiles(s.map(x => x.pai!)).map(p => rest.splice(rest.findIndex(x => x.pai === p), 1)[0]);
}
/** Slide a tile: inside the hand it is inserted there; to or from the draw the two change places and a sorted hand stays sorted. */
export function moveSlot(s: Slot[], from: number, to: number): Slot[] {
  if (from === to) return s;
  const n = [...s];
  if (from === 13 || to === 13) {
    const wasNeat = neat(s.slice(0, 13));
    [n[from], n[to]] = [n[to], n[from]];
    return wasNeat && neat(sortSlotsSafe(n.slice(0, 13))) ? [...sortSlots(n.slice(0, 13)), n[13]] : n;
  }
  n.splice(to, 0, ...n.splice(from, 1));
  return n;
}
const sortSlotsSafe = (s: Slot[]) => (s.every(x => x.pai) ? sortSlots(s) : s);

export function HandRow({ slots, w, sel, lift, onTap, onMove }: { slots: Slot[]; w: number; sel: number | null; lift: (pai: string, drawn: boolean) => boolean; onTap: (i: number) => void; onMove: (from: number, to: number) => void }) {
  const row = React.useRef<HTMLDivElement>(null);
  const start = React.useRef<{ i: number; x: number; id: number; centers: number[] } | null>(null);
  const slid = React.useRef(false);
  const [drag, setDrag] = React.useState<{ i: number; dx: number; to: number } | null>(null);
  const photos = slots.some(s => s.pic);

  const down = (i: number) => (e: React.PointerEvent) => {
    if (!e.isPrimary || e.button > 0) return;
    slid.current = false;
    const centers = [...row.current!.querySelectorAll('.nk-one')].map(x => { const b = x.getBoundingClientRect(); return b.left + b.width / 2; });
    start.current = { i, x: e.clientX, id: e.pointerId, centers };
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x;
    if (!drag && Math.abs(dx) < 7) return;
    if (!drag) { slid.current = true; row.current!.setPointerCapture(e.pointerId); }
    const at = s.centers[s.i] + dx;
    const to = s.centers.reduce((b, c, k) => (Math.abs(c - at) < Math.abs(s.centers[b] - at) ? k : b), s.i);
    setDrag({ i: s.i, dx, to });
  };
  const end = (drop: boolean) => () => {
    if (drop && drag && drag.to !== drag.i) onMove(drag.i, drag.to);
    start.current = null; setDrag(null);
  };
  // A slide ends with a click on some browsers; that click must not choose a tile.
  const tap = (i: number) => () => { if (slid.current) { slid.current = false; return; } onTap(i); };

  const h = Math.round(w * 1.36);
  return (
    <div ref={row} className={`nk-hand${slots.length ? ' stay' : ''}`} onPointerMove={move} onPointerUp={end(true)} onPointerCancel={end(false)}>
      {slots.map((s, i) => (
        <React.Fragment key={s.id}>
          {i === 13 && <span className="gap" />}
          <span className={`nk-one${s.pai && !s.sure ? ' unsure' : ''}${drag?.i === i ? ' drag' : ''}${drag && drag.to === i && drag.i !== i ? ' into' : ''}`}
            style={drag?.i === i ? { transform: `translate(${drag.dx}px, -6px)` } : undefined} onPointerDown={down(i)} onClick={tap(i)}>
            {s.pai ? <Tile pai={s.pai} w={w} picked={sel === i} lift={!drag && sel === null && lift(s.pai, i === 13)} />
              : <span className={`nk-slot hole${sel === i ? ' on' : ''}`} style={{ width: w, height: h }} />}
            {photos && (s.pic ? <img src={s.pic} alt="写真の牌" draggable={false} style={{ width: w }} /> : <span style={{ width: w }} />)}
          </span>
        </React.Fragment>
      ))}
      {Array.from({ length: Math.max(0, 14 - slots.length) }, (_, i) => <React.Fragment key={`e${i}`}>{slots.length + i === 13 && slots.length > 0 && <span className="gap" />}<span className="nk-slot" style={{ width: w, height: h }} /></React.Fragment>)}
    </div>
  );
}
