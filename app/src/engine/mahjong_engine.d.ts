/* tslint:disable */
/* eslint-disable */

export class Game {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Seats that must answer now.
     */
    active(): Uint8Array;
    /**
     * Every seat's full view so far (for rebuilding a session from scratch).
     */
    all_events(pid: number): string;
    done(): boolean;
    /**
     * New MJAI events visible to a seat since the last call (JSON array of objects).
     */
    events(pid: number): string;
    /**
     * Legal moves of a seat as a JSON array of MJAI actions (indexes are move ids).
     */
    legal(pid: number): string;
    /**
     * The whole uncensored MJAI log (for the game record).
     */
    log(): string;
    /**
     * `half`: true for a hanchan (east-south), false for east only.
     */
    constructor(seed: number, half: boolean);
    scores(): Int32Array;
    /**
     * Apply moves: JSON object {"seat": move id}. Returns "" or an error.
     */
    step(moves: string): string;
    /**
     * What ended the last hand (hands, wins), once; "" when nothing new.
     */
    take_reveal(): string;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_game_free: (a: number, b: number) => void;
    readonly game_active: (a: number) => [number, number];
    readonly game_all_events: (a: number, b: number) => [number, number];
    readonly game_done: (a: number) => number;
    readonly game_events: (a: number, b: number) => [number, number];
    readonly game_legal: (a: number, b: number) => [number, number];
    readonly game_log: (a: number) => [number, number];
    readonly game_new: (a: number, b: number) => number;
    readonly game_scores: (a: number) => [number, number];
    readonly game_step: (a: number, b: number, c: number) => [number, number];
    readonly game_take_reveal: (a: number) => [number, number];
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
