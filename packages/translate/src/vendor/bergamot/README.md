<!-- SPDX-License-Identifier: MPL-2.0 -->

# Bergamot translator, its JavaScript (vendored)

The script that starts the WebAssembly build of the Bergamot translation engine, as Firefox ships it
(docs/spec/translate-offline.md). The WebAssembly itself is `engine.wasm` of the `translate` pack.

- Source: `toolkit/components/translations/bergamot-translator/bergamot-translator.js` of
  https://github.com/mozilla-firefox/firefox at `48d55cf7ec80093903e2ef7f58b61a84a22ef716`
  (2026-01-29), SHA-256 `faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d`,
  made there from `inference/` of https://github.com/mozilla/translations at
  `eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d` (v0.6.0). MPL-2.0 (`LICENSE`, from the same folder).

Modifications (GladOffice, 2026-12-31), two lines, each marked in the file: the engine's functions
go to `globalThis`, as `this` is undefined in a module; the function is exported.
