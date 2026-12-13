# rvt-rs WebAssembly build (vendored)

`rvt_wasm.js`, `rvt_wasm.d.ts` and `rvt_wasm_bg.wasm` are the browser build of
[rvt-rs](https://github.com/DrunkOnJava/rvt-rs) (Apache-2.0, © 2026 Griffin Long), an independent
clean-room reader for Revit project files. See `LICENSE-rvt-rs-Apache-2.0`.
Upstream is not affiliated with or endorsed by Autodesk.

Built from commit `13ede98b786e84975c6ab0b7d67e3ce197136745` (rvt-wasm 0.29.0) unmodified:

```sh
cargo install wasm-bindgen-cli --version 0.2.118
rustup target add wasm32-unknown-unknown
cargo build -p rvt-wasm --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir out target/wasm32-unknown-unknown/release/rvt_wasm.wasm
```

It is loaded lazily (only when an `.rvt` file is opened), inside a Web Worker. Nothing is uploaded.
