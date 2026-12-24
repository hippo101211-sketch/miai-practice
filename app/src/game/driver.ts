// Game loop: RiichiEnv engine + Miai opponents. The human seat answers through `onDecision`.
import initEngine, { Game } from '../engine/mahjong_engine.js';
import engineUrl from '../engine/mahjong_engine_bg.wasm?url';
import { AiClient, ALL } from '../ai/client.ts';
import type { Answer, MjaiEvent, StepAnalysisResult } from '../ai/protocol.ts';
import { ronTile } from './dora.ts';
import { applyEvents, emptyTable } from './table.ts';

export type Action = MjaiEvent;

export interface Reveal {
  hands: { hand: string[]; melds: string[][] }[];
  dora: string[];
  /** The tile a ron was called on; null when self-drawn. */
  ron: string | null;
  events: MjaiEvent[];
  wins: { seat: number; han: number; fu: number; yaku: number[]; yakuman: boolean }[];
}

export interface DriverHooks {
  /** New events visible to the human seat. */
  onEvents(events: MjaiEvent[]): void;
  /** The human must choose one of `legal`; resolve with its index. */
  onDecision(legal: Action[]): Promise<number>;
  /** A hand ended (shown before the next one starts). */
  onReveal(r: Reveal): Promise<void>;
  onGameEnd(scores: number[], log: MjaiEvent[]): void;
}

export interface GameOptions { seed: number; half: boolean; human: number; bot: string; pace: number; hint: boolean }

let engineReady: Promise<unknown> | null = null;
export function loadEngine() { return (engineReady ??= initEngine({ module_or_path: engineUrl })); }

function key(a: Action): string {
  switch (a.type) {
    case 'dahai': return `dahai:${a.pai}:${a.tsumogiri ? 1 : 0}`;
    case 'chi': case 'pon': case 'daiminkan': case 'ankan': case 'kakan':
      // The engine names an ankan's tile, Miai does not: its consumed tiles say it all.
      return `${a.type}:${a.type === 'ankan' ? '' : a.pai ?? ''}:${[...((a.consumed as string[]) ?? [])].sort().join(',')}`;
    default: return a.type;
  }
}

export function matchLegal(legal: Action[], reply: Action | null): number {
  const want = key(reply ?? { type: 'none' });
  let i = legal.findIndex(a => key(a) === want);
  if (i < 0 && reply?.type === 'dahai') i = legal.findIndex(a => a.type === 'dahai' && a.pai === reply.pai);
  if (i < 0 && reply?.type === 'dahai') i = legal.findIndex(a => a.type === 'dahai' && String(a.pai).replace('r', '') === String(reply.pai).replace('r', ''));
  if (i < 0) i = legal.findIndex(a => a.type === 'none');
  return i < 0 ? 0 : i;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export class Driver {
  game: Game | null = null;
  stopped = false;
  hintEvents: MjaiEvent[] = [];
  hintLast: Answer | null = null;
  private hintPending: MjaiEvent[] = [];
  private hintChain: Promise<unknown> = Promise.resolve();
  constructor(readonly ai: AiClient, readonly hooks: DriverHooks) {}

  async run(o: GameOptions) {
    await loadEngine();
    const g = (this.game = new Game(o.seed, o.half));
    const seats = [0, 1, 2, 3];
    const name = (s: number) => (s === o.human ? 'hint' : `ai${s}`);
    for (const s of seats) await this.ai.open(name(s), s, o.bot, !o.half, s === o.human ? ALL : 8);
    // Each opponent's session is fed as soon as it sees new events; its answer is awaited only when it must act.
    const thinking: (Promise<StepAnalysisResult | null> | null)[] = [null, null, null, null];
    const chain: Promise<unknown>[] = seats.map(() => Promise.resolve());
    const pull = () => {
      for (const s of seats) {
        const ev = JSON.parse(g.events(s)) as MjaiEvent[];
        if (!ev.length) continue;
        const startAt = ev.findIndex(e => e.type === 'start_kyoku');
        if (s === o.human) {
          this.hooks.onEvents(ev);
          if (startAt >= 0) {
            this.hintEvents = ev.slice(startAt); this.hintPending = ev.slice(startAt); this.hintLast = null;
            this.hintChain = this.hintChain.then(() => this.ai.reset('hint'));
          } else { this.hintEvents.push(...ev); this.hintPending.push(...ev); }
          if (o.hint) void this.hint();
          continue;
        }
        const feedEv = startAt >= 0 ? ev.slice(startAt) : ev;
        const p = chain[s].then(async () => {
          if (startAt >= 0) await this.ai.reset(name(s));
          return this.ai.feed(name(s), feedEv);
        });
        chain[s] = p.catch(() => null);
        thinking[s] = p;
      }
    };
    while (!g.done() && !this.stopped) {
      pull();
      const active = [...g.active()];
      if (!active.length) break;
      const moves: Record<number, number> = {};
      const started = performance.now();
      const human = active.includes(o.human) ? (async () => {
        const legal = JSON.parse(g.legal(o.human)) as Action[];
        return legal.length === 1 ? 0 : this.hooks.onDecision(legal);
      })() : null;
      for (const s of active) {
        if (s === o.human) continue;
        const r = thinking[s] ? await thinking[s] : null;
        thinking[s] = null;
        moves[s] = matchLegal(JSON.parse(g.legal(s)) as Action[], r?.reply ?? null);
      }
      if (human) moves[o.human] = await human;
      else if (o.pace > 0) await sleep(Math.max(0, o.pace - (performance.now() - started)));
      if (this.stopped) return;
      const err = g.step(JSON.stringify(moves));
      if (err) throw new Error(err);
      const rv = g.take_reveal();
      if (rv) { await this.hooks.onReveal({ ...JSON.parse(rv), ron: ronTile(JSON.parse(g.log())) } as Reveal); pull(); }
    }
    if (g.done()) { pull(); this.hooks.onGameEnd([...g.scores()], JSON.parse(g.log())); }
  }

  /** Every seat's concealed tiles right now (the drawn tile last), for the open-hands review mode. */
  hands(): string[][] {
    if (!this.game) return [];
    const log = JSON.parse(this.game.log()) as MjaiEvent[];
    const from = log.map(e => e.type).lastIndexOf('start_kyoku');
    if (from < 0) return [];
    return [0, 1, 2, 3].map(s => { const t = applyEvents(emptyTable(s), log.slice(from)); return t.drawn ? [...t.hand, t.drawn] : t.hand; });
  }

  /** Miai's view of the human's current decision (feeds what the hint session has not seen yet). */
  hint(): Promise<Answer | null> {
    const p = this.hintChain.then(async () => {
      if (this.hintPending.length) { const ev = this.hintPending; this.hintPending = []; this.hintLast = await this.ai.ask('hint', ev); }
      return this.hintLast;
    });
    this.hintChain = p.catch(() => null);
    return p;
  }
}
