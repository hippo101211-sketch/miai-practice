import React from 'react';

export interface Call { id: number; text: string; who: string; riichi: boolean }
const TEXT: Record<string, string> = { reach: 'リーチ', pon: 'ポン', chi: 'チー', daiminkan: 'カン', ankan: 'カン', kakan: 'カン' };
const WHO = ['あなた', '下家', '対面', '上家'];
let nextId = 1;

export function callsIn(events: { type: string; actor?: unknown }[], seat: number): Call[] {
  return events.filter(e => e.type in TEXT).map(e => ({ id: nextId++, text: TEXT[e.type], who: WHO[((e.actor as number) - seat + 4) % 4], riichi: e.type === 'reach' }));
}

/** Riichi and calls announced one after another in the middle of the table. Taps go through it. */
export function Callout({ calls, onDone }: { calls: Call[]; onDone: () => void }) {
  const c = calls[0];
  React.useEffect(() => {
    if (!c) return;
    const t = setTimeout(onDone, c.riichi ? 1900 : 1000);
    return () => clearTimeout(t);
  }, [c?.id]);
  if (!c) return null;
  return (
    <div key={c.id} className={`callout ${c.riichi ? 'riichi' : 'call'}`} role="status" aria-label={`${c.who} ${c.text}`}>
      <i className="co-dim" />
      {c.riichi && <i className="co-rays" />}
      <i className="co-band" />
      <div className="co-text" aria-hidden="true">{[...c.text].map((ch, i) => <b key={i} style={{ animationDelay: `${0.12 + i * 0.09}s` }}>{ch}</b>)}</div>
      {c.riichi && <i className="co-stick" />}
      {c.riichi && <i className="co-flash" />}
      <span className="co-who" aria-hidden="true">{c.who}</span>
    </div>
  );
}
