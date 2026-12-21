// Tile names (MJAI): 1m..9m, 1p..9p, 1s..9s, E S W N P F C, red fives 5mr 5pr 5sr.
const ORDER = ['1m','2m','3m','4m','5m','6m','7m','8m','9m','1p','2p','3p','4p','5p','6p','7p','8p','9p','1s','2s','3s','4s','5s','6s','7s','8s','9s','E','S','W','N','P','F','C'];
export const kindOf = (t: string) => (t.endsWith('r') ? t.slice(0, 2) : t);
export const rank = (t: string) => ORDER.indexOf(kindOf(t)) * 2 + (t.endsWith('r') ? 1 : 0);
export const sortTiles = (ts: string[]) => [...ts].sort((a, b) => rank(a) - rank(b));
const HON: Record<string, string> = { E: '東', S: '南', W: '西', N: '北', P: '白', F: '發', C: '中' };
const SUIT: Record<string, string> = { m: '萬', p: '筒', s: '索' };
export function tileJa(t: string): string {
  const k = kindOf(t);
  if (HON[k]) return HON[k];
  return `${t.endsWith('r') ? '赤' : ''}${k[0]}${SUIT[k[1]]}`;
}
export const WIND = ['東', '南', '西', '北'];
export const YAKU: Record<number, string> = {
  1: '門前清自摸和', 2: '立直', 3: '槍槓', 4: '嶺上開花', 5: '海底摸月', 6: '河底撈魚', 7: '役牌 白', 8: '役牌 發', 9: '役牌 中',
  10: '自風牌', 11: '場風牌', 12: '断幺九', 13: '一盃口', 14: '平和', 15: '混全帯幺九', 16: '一気通貫', 17: '三色同順',
  18: 'ダブル立直', 19: '三色同刻', 20: '三槓子', 21: '対々和', 22: '三暗刻', 23: '小三元', 24: '混老頭', 25: '七対子',
  26: '純全帯幺九', 27: '混一色', 28: '二盃口', 29: '清一色', 30: '一発', 31: 'ドラ', 32: '赤ドラ', 33: '裏ドラ', 34: '抜きドラ',
  35: '天和', 36: '地和', 37: '大三元', 38: '四暗刻', 39: '字一色', 40: '緑一色', 41: '清老頭', 42: '国士無双', 43: '小四喜',
  44: '四槓子', 45: '九蓮宝燈', 47: '純正九蓮宝燈', 48: '四暗刻単騎', 49: '国士無双十三面', 50: '大四喜',
};
