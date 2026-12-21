# 麻雀練習（Miai）

ブラウザだけで動く麻雀の練習アプリです。Miai 3人と天鳳ルールで対局し、ヒントで「Miai ならどう打つか」と「なぜその手か」を確認できます。AI の計算もルール処理もすべて端末の中（WebAssembly）で行い、サーバーには何も送りません。

**AI：[Miai Mahjong](https://riichi.miai.moe/) by nanomena**
Miai の作者の希望により、オンライン対局中のリアルタイム補助には使わないでください。

## 構成

| 場所 | 中身 |
| --- | --- |
| `app/` | Vite + React の画面。`app/src/ai/` が Mikiri を動かす Web Worker、`app/src/game/` が対局の進行、`app/src/hint/` がヒントの説明文 |
| `app/public/mikiri/` | Mikiri v2612 の WebAssembly ビルド |
| `app/public/models/` | Miai のモデル riichi-4p-2612（無改変） |
| `app/src/engine/` | RiichiEnv を WebAssembly にした対局エンジン（`engine/` からビルド） |
| `engine/` | RiichiEnv の `GameState` をブラウザから使うための Rust ラッパー |
| `patches/` | RiichiEnv v0.4.12 に当てた変更 |
| `scripts/` | Mikiri の WebAssembly ビルド用スクリプト |

ビルド済みの wasm はリポジトリに含めているので、画面だけなら `app/` で `npm ci && npm run dev` で動きます。

## 一からビルドする場合

1. `vendor/` に [nanomena/mikiri](https://github.com/nanomena/mikiri) の `v2612` と [smly/RiichiEnv](https://github.com/smly/RiichiEnv) の `v0.4.12` を clone する
2. RiichiEnv に `patches/riichienv-v0.4.12-prev-win-results.patch` を当てる
3. Mikiri：Emscripten を入れて、`scripts/build_mikiri_wasm.sh` を `vendor/mikiri/bindings/web/` に置いて実行し、`dist/` の `mikiri.mjs` `mikiri.wasm` `mikiri.json` を `app/public/mikiri/` へ
4. エンジン：`engine/` で `cargo build --release --target wasm32-unknown-unknown`、続けて `wasm-bindgen --target web --out-dir ../app/src/engine target/wasm32-unknown-unknown/release/mahjong_engine.wasm`
5. モデル：Miai Riichi Viewer に入っている `riichi-4p-2612.safetensors` を `app/public/models/` へ

## ライセンス

部分ごとにライセンスが違います。詳しくは [app/public/licenses/NOTICE.txt](app/public/licenses/NOTICE.txt) と、アプリ内の「クレジットとライセンス」を見てください。

- モデルの重み：Miai Model License 1.0（© 2026 nanomena、無改変）
- Mikiri：MIT
- RiichiEnv と `engine/`：Apache License 2.0（RiichiEnv は変更あり。`patches/` 参照）
- `app/src/hint/explain.ts`：Miai Riichi Viewer 由来、CPAL 1.0
- 牌の絵：FluffyStuff/riichi-mahjong-tiles（CC0）
- それ以外のこのリポジトリのコード：Apache License 2.0
