import React from 'react';

const BASE = import.meta.env.BASE_URL;

export function Tile(props: { pai?: string | null; w: number; back?: boolean; side?: boolean; dim?: boolean; giri?: boolean; called?: boolean; reach?: boolean; mark?: boolean; onClick?: () => void; lift?: boolean; picked?: boolean }) {
  const { pai, w, back, side, dim, giri, called, reach, mark, onClick, lift, picked } = props;
  const h = Math.round(w * 1.36);
  const style: React.CSSProperties = side ? { width: h, height: w } : { width: w, height: h };
  const cls = ['tile', back ? 'back' : '', side ? 'side' : '', dim ? 'dim' : '', giri ? 'giri' : '', called ? 'called' : '', reach ? 'reach' : '', mark ? 'mark' : '', onClick ? 'tap' : '', lift ? 'lift' : '', picked ? 'picked' : '', pai?.endsWith('r') ? 'red' : ''].filter(Boolean).join(' ');
  return (
    <span className={cls} style={style} onClick={onClick}>
      {!back && pai ? <img src={`${BASE}tiles/${pai}.svg`} alt={pai} draggable={false} style={side ? { width: w * 0.86, height: h * 0.86, transform: 'rotate(90deg)' } : undefined} /> : null}
    </span>
  );
}
