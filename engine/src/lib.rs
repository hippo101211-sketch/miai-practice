//! Full game loop of RiichiEnv for the browser.
//! Copyright 2026. Licensed under Apache-2.0, like RiichiEnv, which it wraps.

use std::collections::HashMap;

use riichienv_core::action::{Action, ActionType};
use riichienv_core::parser::tid_to_mjai;
use riichienv_core::rule::GameRule;
use riichienv_core::state::GameState;
use riichienv_core::state::legal_actions::GameStateLegalActions;
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Game {
    s: GameState,
    cursor: [usize; 4],
    global_cursor: usize,
    reveal: Option<Value>,
}

fn tiles(ts: &[u8]) -> Vec<String> {
    let mut v: Vec<u8> = ts.to_vec();
    v.sort();
    v.into_iter().map(tid_to_mjai).collect()
}

fn action_json(a: &Action) -> Value {
    serde_json::from_str(&a.to_mjai()).unwrap_or(Value::Null)
}

#[wasm_bindgen]
impl Game {
    /// `half`: true for a hanchan (east-south), false for east only.
    #[wasm_bindgen(constructor)]
    pub fn new(seed: f64, half: bool) -> Game {
        let s = GameState::new(if half { 2 } else { 1 }, false, Some(seed as u64), 0, GameRule::default_tenhou());
        Game { s, cursor: [0; 4], global_cursor: 0, reveal: None }
    }

    pub fn done(&self) -> bool {
        self.s.is_done
    }

    /// Seats that must answer now.
    pub fn active(&self) -> Vec<u8> {
        if self.s.is_done {
            return Vec::new();
        }
        self.s.active_players.clone()
    }

    /// Legal moves of a seat as a JSON array of MJAI actions (indexes are move ids).
    pub fn legal(&self, pid: u8) -> String {
        let drawn = self.s.drawn_tile;
        let v: Vec<Value> = self.s._get_legal_actions_internal(pid).iter().map(|a| {
            let mut j = action_json(a);
            if a.action_type == ActionType::Discard {
                j["tsumogiri"] = Value::Bool(a.tile.is_some() && a.tile == drawn && self.s.current_player == pid);
            }
            j
        }).collect();
        Value::Array(v).to_string()
    }

    /// New MJAI events visible to a seat since the last call (JSON array of objects).
    pub fn events(&mut self, pid: u8) -> String {
        let log = &self.s.mjai_log_per_player[pid as usize];
        let start = self.cursor[pid as usize].min(log.len());
        let out: Vec<Value> = log[start..].iter().filter_map(|e| serde_json::from_str(e).ok()).collect();
        self.cursor[pid as usize] = log.len();
        Value::Array(out).to_string()
    }

    /// Every seat's full view so far (for rebuilding a session from scratch).
    pub fn all_events(&self, pid: u8) -> String {
        let out: Vec<Value> = self.s.mjai_log_per_player[pid as usize].iter().filter_map(|e| serde_json::from_str(e).ok()).collect();
        Value::Array(out).to_string()
    }

    /// Apply moves: JSON object {"seat": move id}. Returns "" or an error.
    pub fn step(&mut self, moves: &str) -> String {
        let parsed: HashMap<String, usize> = match serde_json::from_str(moves) {
            Ok(m) => m,
            Err(e) => return format!("bad moves: {e}"),
        };
        let mut actions: HashMap<u8, Action> = HashMap::new();
        for (k, idx) in parsed {
            let pid: u8 = match k.parse() { Ok(p) => p, Err(_) => return format!("bad seat {k}") };
            let legal = self.s._get_legal_actions_internal(pid);
            match legal.get(idx) {
                Some(a) => { actions.insert(pid, a.clone()); }
                None => return format!("seat {pid}: move {idx} out of range ({})", legal.len()),
            }
        }
        // Hands before the step, shown if the hand ends in it.
        let hands: Vec<Value> = self.s.players.iter().map(|p| json!({
            "hand": tiles(&p.hand),
            "melds": p.melds.iter().map(|m| tiles(&m.tiles)).collect::<Vec<_>>(),
        })).collect();
        let dora: Vec<String> = self.s.wall.dora_indicators.iter().map(|&t| tid_to_mjai(t)).collect();
        let before = self.s.mjai_log.len();
        self.s.step(&actions);
        if let Some(err) = self.s.last_error.take() {
            return err;
        }
        let new: Vec<Value> = self.s.mjai_log[before..].iter().filter_map(|e| serde_json::from_str(e).ok()).collect();
        let ended = new.iter().any(|e| matches!(e["type"].as_str(), Some("hora") | Some("ryukyoku")));
        if ended {
            let results = if !self.s.win_results.is_empty() { self.s.win_results.clone() } else { std::mem::take(&mut self.s.prev_win_results) };
            let wins: Vec<Value> = results.iter().map(|(seat, r)| json!({
                "seat": seat, "han": r.han, "fu": r.fu, "yaku": r.yaku, "yakuman": r.yakuman,
                "ron": r.ron_agari, "tsumo_oya": r.tsumo_agari_oya, "tsumo_ko": r.tsumo_agari_ko,
            })).collect();
            self.reveal = Some(json!({ "hands": hands, "dora": dora, "events": new, "wins": wins }));
        }
        self.global_cursor = self.s.mjai_log.len();
        String::new()
    }

    /// What ended the last hand (hands, wins), once; "" when nothing new.
    pub fn take_reveal(&mut self) -> String {
        self.reveal.take().map(|v| v.to_string()).unwrap_or_default()
    }

    pub fn scores(&self) -> Vec<i32> {
        self.s.players.iter().map(|p| p.score).collect()
    }

    /// The whole uncensored MJAI log (for the game record).
    pub fn log(&self) -> String {
        let out: Vec<Value> = self.s.mjai_log.iter().filter_map(|e| serde_json::from_str(e).ok()).collect();
        Value::Array(out).to_string()
    }
}
