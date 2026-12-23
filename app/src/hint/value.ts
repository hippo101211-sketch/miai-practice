// Points each option is worth: this hand's expected score change, and the final result with a rule's uma and oka.
// Miai forecasts how the hand ends (32 classes per option); who pays is not part of that forecast, so it is spread evenly
// except for a deal-in, which follows Miai's per-opponent danger for the discarded tile.
import type { StepAnalysisResult } from '../ai/protocol.ts';
import { tileJa } from '../game/tiles.ts';

export interface Rule { name: string; start: number; back: number; uma: [number, number, number, number] }
export const RULES: Rule[] = [
  { name: '天鳳（25000持ち30000返し・ウマ10-20）', start: 25000, back: 30000, uma: [20, 10, -10, -20] },
  { name: 'Mリーグ（25000持ち30000返し・ウマ10-30）', start: 25000, back: 30000, uma: [30, 10, -10, -30] },
];

export interface Situation { me: number; oya: number; scores: number[]; honba: number; kyotaku: number; allLast: boolean }
export interface OptionValue { label: string; p: number; hand: number; total: number; rankP: number[] }

const TIERS = [1000, 2000, 4000, 8000, 12000, 18000];

/** Final points for every seat: (score − return) / 1000 + uma, with the oka to first. Ties go to the seat nearer the first dealer. */
export function finalPoints(scores: number[], rule: Rule, firstOya = 0): { pts: number[]; rank: number[] } {
  const order = [0, 1, 2, 3].sort((a, b) => scores[b] - scores[a] || ((a - firstOya + 4) % 4) - ((b - firstOya + 4) % 4));
  const oka = ((rule.back - rule.start) * 4) / 1000;
  const pts = [0, 0, 0, 0], rank = [0, 0, 0, 0];
  order.forEach((s, r) => { rank[s] = r; pts[s] = (scores[s] - rule.back) / 1000 + rule.uma[r] + (r === 0 ? oka : 0); });
  return { pts, rank };
}

function labelOf(m: { type: string; pai?: unknown } | null): string {
  if (!m) return '—';
  if (m.type === 'dahai') return `${tileJa(m.pai as string)} 切り`;
  if (m.type === 'reach_dahai') return `リーチ（${tileJa(m.pai as string)} 切り）`;
  if (m.type === 'hora') return 'ツモ和了';
  if (m.type === 'ankan') return '暗槓';
  if (m.type === 'kakan') return '加槓';
  if (m.type === 'ryukyoku') return '九種九牌';
  if (m.type === 'none') return '鳴かない';
  if (m.type === 'pon') return `ポン（${tileJa(m.pai as string)}）`;
  if (m.type === 'daiminkan') return `カン（${tileJa(m.pai as string)}）`;
  if (m.type === 'chi') return `チー（${((m as { consumed?: string[] }).consumed ?? []).map(tileJa).join('')}）`;
  return m.type;
}

const TILE_ROWS = ['1m','2m','3m','4m','5m','6m','7m','8m','9m','1p','2p','3p','4p','5p','6p','7p','8p','9p','1s','2s','3s','4s','5s','6s','7s','8s','9s','E','S','W','N','P','F','C','5mr','5pr','5sr'];

/** Which opponent (0–2, in seat order after us) a deal-in with this tile would go to. */
function dealInShare(r: StepAnalysisResult, pai: string | undefined): number[] {
  const td = r.tile_danger;
  const t = pai === undefined ? -1 : TILE_ROWS.indexOf(pai);
  if (!td || t < 0) return [1 / 3, 1 / 3, 1 / 3];
  const per = [0, 1, 2].map(o => { const b = (t * td.opponents + o) * td.classes; return td.probs.slice(b + 1, b + td.classes).reduce((a, x) => a + x, 0); });
  const all = per.reduce((a, b) => a + b, 0);
  return all > 0 ? per.map(x => x / all) : [1 / 3, 1 / 3, 1 / 3];
}

export function valuesOf(r: StepAnalysisResult, st: Situation, rule: Rule): OptionValue[] {
  const out: OptionValue[] = [];
  for (const c of r.top_k) {
    const o = c.outcome;
    if (!o || o.length < 32) continue;
    const m = c.mjai as { type: string; pai?: string } | null;
    const riichi = m?.type === 'reach_dahai';
    const base = [...st.scores];
    let pot = st.kyotaku * 1000;
    if (riichi) { base[st.me] -= 1000; pot += 1000; }
    const opp = [1, 2, 3].map(k => (st.me + k) % 4);
    // Every way the hand can end, with its chance and the scores after it.
    const ends: { p: number; scores: number[] }[] = [];
    const add = (p: number, f: (s: number[]) => void) => { if (p <= 0) return; const s = [...base]; f(s); ends.push({ p, scores: s }); };
    const win = (s: number[], w: number, v: number, payer: number | null) => {
      const oyaWin = w === st.oya;
      const full = v * (oyaWin ? 1.5 : 1) + 300 * st.honba;
      if (payer !== null) { s[payer] -= full; s[w] += full; }
      else {
        for (let x = 0; x < 4; x++) {
          if (x === w) continue;
          const pay = oyaWin ? v * 0.5 : x === st.oya ? v * 0.5 : v * 0.25;
          s[x] -= pay + 100 * st.honba; s[w] += pay + 100 * st.honba;
        }
      }
      s[w] += pot;
    };
    for (let k = 0; k < 18; k++) {
      const p = o[k], v = TIERS[k % 6];
      // A declared tsumo is a tsumo; otherwise half tsumo, half ron from one of the three.
      const tsumo = m?.type === 'hora' ? 1 : 0.5;
      add(p * tsumo, s => win(s, st.me, v, null));
      for (const x of opp) add((p * (1 - tsumo)) / 3, s => win(s, st.me, v, x));
    }
    add(o[18], () => {});
    for (let k = 0; k < 6; k++) for (const w of opp) add(o[19 + k] / 3, s => win(s, w, TIERS[k], null));
    // Ron between others: our score stays; only the sticks move, to one of the three.
    for (const w of opp) add(o[25] / 3, s => { s[w] += pot; });
    const share = dealInShare(r, m?.pai);
    for (let k = 0; k < 6; k++) opp.forEach((w, i) => add(o[26 + k] * share[i], s => win(s, w, TIERS[k], st.me)));
    const sum = ends.reduce((a, e) => a + e.p, 0) || 1;
    let hand = 0, total = 0;
    const rankP = [0, 0, 0, 0];
    for (const e of ends) {
      const w = e.p / sum;
      hand += w * (e.scores[st.me] - st.scores[st.me]);
      const f = finalPoints(e.scores, rule);
      total += w * f.pts[st.me];
      rankP[f.rank[st.me]] += w;
    }
    const label = labelOf(m);
    // Discarding the drawn tile or the same tile from the hand is one choice here; keep Miai's likelier one.
    const same = out.find(x => x.label === label);
    if (same) { same.p += c.prob; continue; }
    out.push({ label, p: c.prob, hand, total, rankP });
  }
  return out;
}
