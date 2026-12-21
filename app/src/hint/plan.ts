// Which yaku a hand is heading for, read from its tiles. Miai gives no reasons, so this is our own reading.
export interface MeldSet { type: string; kinds: number[] }
export interface Plan {
  name: string;
  /** Whether a tile of this kind belongs to the plan. */
  uses: (kind: number) => boolean;
  /** How far along: higher is closer. Only for ordering. */
  weight: number;
}

const SUITS = ['萬子', '筒子', '索子'];
const HONOUR = ['東', '南', '西', '北', '白', '發', '中'];
const yao = (k: number) => k >= 27 || k % 9 === 0 || k % 9 === 8;
const mid = (k: number) => k < 27 && k % 9 >= 3 && k % 9 <= 5;
const suitOf = (k: number) => (k >= 27 ? -1 : Math.floor(k / 9));

/** c: the concealed hand as 34 counts. yakuhai: kinds that are yaku as a triplet (dragons, round and seat wind). */
export function plansOf(c: readonly number[], melds: readonly MeldSet[], yakuhai: readonly number[], visible: readonly number[]): Plan[] {
  const all = [...c];
  for (const m of melds) for (const k of m.kinds) all[k]++;
  const total = all.reduce((a, b) => a + b, 0);
  const hasChi = melds.some(m => m.type === 'chi');
  const plans: Plan[] = [];

  // 役牌: a pair or more of a yaku honour, unless the last copies are gone.
  for (const k of [...new Set(yakuhai)]) {
    const n = all[k];
    if (n >= 3 || (n === 2 && 4 - visible[k] >= 1)) plans.push({ name: `役牌（${HONOUR[k - 27]}）`, uses: x => x === k, weight: n >= 3 ? 10 : 6 });
  }

  // 染め手: one suit (and honours).
  const hon = all.slice(27).reduce((a, b) => a + b, 0);
  let bestSuit = -1, bestIn = 0;
  for (let s = 0; s < 3; s++) {
    const n = all.slice(s * 9, s * 9 + 9).reduce((a, b) => a + b, 0);
    if (n > bestIn) { bestIn = n; bestSuit = s; }
  }
  if (bestSuit >= 0) {
    const other = total - bestIn - hon;
    const meldsFit = melds.every(m => m.kinds.every(k => k >= 27 || suitOf(k) === bestSuit));
    if (meldsFit && other === 0 && hon === 0 && bestIn >= 10) {
      plans.push({ name: `清一色（${SUITS[bestSuit]}）`, uses: k => suitOf(k) === bestSuit, weight: 9 });
    } else if (meldsFit && other <= 3 && bestIn >= 5 && bestIn + hon >= 10) {
      plans.push({ name: `混一色（${SUITS[bestSuit]}）`, uses: k => k >= 27 || suitOf(k) === bestSuit, weight: 8 - other });
    }
  }

  // タンヤオ: almost no terminals or honours.
  const nYao = all.reduce((a, n, k) => a + (yao(k) ? n : 0), 0);
  const meldYao = melds.some(m => m.kinds.some(yao));
  if (!meldYao && nYao <= 2) plans.push({ name: 'タンヤオ', uses: k => !yao(k), weight: 7 - nYao });

  // チャンタ・純チャン: every block touching a terminal or honour.
  const nMid = all.reduce((a, n, k) => a + (mid(k) ? n : 0), 0);
  const meldsYao = melds.every(m => m.kinds.some(yao));
  if (meldsYao && nMid <= 1 && nYao >= 5) {
    plans.push({ name: hon === 0 ? '純チャン' : 'チャンタ', uses: k => !mid(k), weight: 5 + nYao / 4 });
  }

  // 七対子・対々和: many pairs.
  const pairs = c.filter(n => n >= 2).length;
  const trips = c.filter(n => n >= 3).length + melds.filter(m => m.type !== 'chi').length;
  if (melds.length === 0 && pairs >= 4) plans.push({ name: '七対子', uses: k => c[k] >= 2, weight: pairs });
  if (!hasChi && pairs + melds.length >= 4 && trips >= 1 + (melds.length > 0 ? 0 : 1)) {
    plans.push({ name: '対々和', uses: k => c[k] >= 2 || melds.some(m => m.kinds.includes(k)), weight: trips + pairs / 2 });
  }

  // 三色同順: the same run in all three suits, 7 of its 9 tiles in hand.
  let bestRun = -1, bestHave = 0;
  for (let n = 0; n <= 6; n++) {
    let have = 0;
    for (let s = 0; s < 3; s++) for (let d = 0; d < 3; d++) if (all[s * 9 + n + d] > 0) have++;
    if (have > bestHave) { bestHave = have; bestRun = n; }
  }
  if (bestHave >= 7) {
    const n = bestRun;
    plans.push({ name: `三色（${n + 1}${n + 2}${n + 3}）`, uses: k => k < 27 && k % 9 >= n && k % 9 <= n + 2, weight: bestHave - 2 });
  }

  // 一気通貫: 1 to 9 of one suit, 7 of the 9 in hand.
  for (let s = 0; s < 3; s++) {
    let have = 0;
    for (let d = 0; d < 9; d++) if (all[s * 9 + d] > 0) have++;
    if (have >= 7) plans.push({ name: `一気通貫（${SUITS[s]}）`, uses: k => suitOf(k) === s, weight: have - 2 });
  }

  return plans.sort((a, b) => b.weight - a.weight).slice(0, 3);
}
