<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music MP3 WASM

The Apache-2.0 wrapper pins the unmodified Apache-2.0 `rusty_mp3` 1.0.2 crate.
Only stereo CBR 192 kbit/s is exposed, matching the Music export caller.
The Rust crate has no runtime or build dependencies of its own.

Build from the repository root (Rust with the wasm32-unknown-unknown target):

```sh
node tools/mp3-wasm/build.mjs
cargo test --locked --manifest-path tools/mp3-wasm/Cargo.toml -j 2 -- --test-threads=2
bun run --filter @gladoffice/music test tests/audio-mp3.test.ts --maxWorkers 2
```

The build runs `cargo build --locked --release --target wasm32-unknown-unknown -j 4`,
then `wasm-opt -Oz` if available, and writes `apps/music/src/rusty_mp3.wasm`.
No wasm-bindgen glue or runtime downloads from other origins are needed.
The 2026-10-24 build used rustc 1.94.0 without wasm-opt: 135,863 bytes raw,
57,159 bytes Brotli quality 11. The web notice generator includes the pinned
crate's full license and the Rust standard library inventory. On a clean build
machine, run the Rust test command first to fetch the locked source for the
offline notice inventory; CI does this before the web build.

The wrapper sanitizes PCM, appends 2,304 silent stereo frames, finishes before
reading packets, then repairs the Info frame. The frame count excludes the
metadata frame. The 36-byte LAME-style extension records encoder delay 528 and
end padding `audio_frames * 1152 - input_frames - 528` (12 bits each).
`LAMEr1.02` is a recognizable tag-layout signature, not a claim to use LAME.
The 192 kbit/s Info frame has room for the extension without changing its size
or any audio bytes; its existing whole-file byte count remains correct.

The FFmpeg regression measures the untrimmed chirp alignment at both 44.1 and
48 kHz: 1,057 samples, including FFmpeg's 529-sample decoder delay. It removes
only the extension signature to disable trimming for that measurement. With
the signature restored, the test checks exact decoded sample counts, including
a one-sample source, and the final 400 samples' error against the input.
It uses real seekable MP3 files because FFmpeg pipe input omits end trimming.
FFmpeg is an optional verification tool; it is never shipped or used by the app.

The Chromium Music export regression (2026-10-24, production preview on 4244)
measured 71.180000 seconds / 3,139,038 samples for both the WAV source and the
MP3 decoded through `AudioContext.decodeAudioData`; all three Music E2E cases
passed. The 44.1 and 48 kHz FFmpeg 50 ms cases decode to exactly 2,205 and 2,400
samples respectively; 1 / 1,151 / 1,153-sample inputs decode exactly too.
