<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music MP3 WASM

The Apache-2.0 wrapper pins the unmodified Apache-2.0 `rusty_mp3` 1.0.5 crate.
Only CBR is exposed, mono or stereo. `open_mp3` takes the bitrate in kbit/s
(the Audio editor's Save As choice, owner decision #34, 2026-11-14); 0 is 192 kbit/s, the
Music export's rate. `push_mp3` takes the channel count: 1 is mono, any other stereo, so an MP3 written back into itself stays mono (owner decision,
2026-12-18; docs/spec/audio.md, Bitrate). The sample rate is any of the nine MPEG-1, 2 and
2.5 Layer III rates (8, 11.025, 12, 16, 22.05, 24, 32, 44.1 and 48 kHz), and it chooses the
MPEG version; rusty_mp3 snaps the bitrate to that version's table, so MPEG-2 and 2.5 files
stop at 160 kbit/s (192 asked is 160) and start at 8.
The host fills one `alloc_pcm` buffer again for every piece of the sound and gives it to
`push_mp3`; `finish_mp3` returns the file. One block of WebAssembly memory is at most 2 GiB, so
the whole sound at once stopped at 93 minutes of 48 kHz stereo (2026-12-24). Nothing is freed:
each file has a WebAssembly instance of its own.
The Rust crate has no runtime or build dependencies of its own. The desktop app links it
natively and calls `encode` (`apps/desktop/native/core/src/native/mp3.rs`;
docs/spec/native-compute.md, MP3 encoding); the C-ABI functions exist only in the
WebAssembly build.

Build from the repository root (Rust with the wasm32-unknown-unknown target):

```sh
node tools/mp3-wasm/build.mjs
cargo test --locked --manifest-path tools/mp3-wasm/Cargo.toml -j 2 -- --test-threads=2
bun run --filter @gladoffice/music test tests/audio-mp3.test.ts --maxWorkers 2
```

The build runs `cargo build --locked --release --target wasm32-unknown-unknown -j 4`,
then `wasm-opt -Oz` if available, and writes `packages/audio-core/src/encoders/rusty_mp3.wasm`.
No wasm-bindgen glue or runtime downloads from other origins are needed.
The build maps the home folder to `~` in the source paths of panic messages
(`--remap-path-prefix`), so the binary names no local user. The 2026-11-07 build used
rustc 1.94.0 without wasm-opt: 141,854 bytes raw, 59,165 bytes Brotli quality 11
(previously 135,863 / 57,159 bytes with 1.0.2); the 2026-11-14 build with the bitrate
argument, same rustc: 141,859 / 59,249 bytes; the 2026-12-17 one that takes the samples over
(`encode_owned`): 141,662 / 59,216 bytes; the 2026-12-18 build with the channel count and
every MPEG rate, same rustc (`RUSTUP_TOOLCHAIN=1.94.0`), still without wasm-opt: 141,745 /
59,151 bytes. Its stereo files are byte for byte the earlier build's
(`packages/audio-core/tests/encode.test.ts` and `tests/fixtures/tone-1s-128.mp3`). FFmpeg
8.0.1 decodes its mono MPEG-2 and 2.5 files to their exact lengths (50 samples at 8 kHz,
1,103 at 11.025 kHz, 576 at 24 kHz, 16,001 at 16 kHz, 22,050 at 22.05 kHz). The 2026-12-22
build with the `Xing` name (below), same rustc: 142,187 / 59,314 bytes; its files differ from
the earlier build's only in the tag's name and the tag's CRC. The 2026-12-24 build that takes
the sound in pieces, same rustc: 142,158 / 59,267 bytes, its files byte for byte the earlier
build's (0 to 1,000,000 samples, mono and stereo).
The web notice generator includes the pinned crate's full license and the Rust
standard library inventory. On a clean build machine, run the Rust test command
first to fetch the locked source for the
offline notice inventory; CI does this before the web build.

The wrapper only sanitizes PCM (non-finite values become zero, finite values
are clamped to ±1), then encodes, finishes and drains packets. Upstream 1.0.5
only silences NaN and clamps other inputs, including infinities, to ±8, so this
normalization remains necessary for our export contract. The wrapper adds no
tail padding. It renames the tag of the first frame from `Info` to `Xing` and makes
the tag's CRC anew: Apple's decoder takes the length of an `Info` file from its bytes
over the average frame size, not from the tag's frame count, and as upstream pads no
frame, that cut the end off every 44.1 kHz file in Safari (measured on GitHub's macOS,
71 s of mono at 64 kbit/s, 2026-12-22: `Info` 13,824 samples short, `Xing` exact).

Upstream `finish()` flushes every input sample and completes the first
frame, with at least two audio frames even for tiny inputs. The frame count
excludes the metadata frame. A seek table precedes the 36-byte LAME-style
extension, whose `LAMErusty` signature identifies the tag layout, not the codec.
It records encoder delay 528, end padding
`audio_frames * 1152 - input_frames - 528` (12 bits each), music length and valid
music/tag CRCs. Every stereo frame, including the tag, uses joint stereo.

The FFmpeg regression measures the untrimmed chirp alignment at both 44.1 and
48 kHz: 1,057 samples, including FFmpeg's 529-sample decoder delay. It removes
only the extension signature to disable trimming for that measurement. With
the signature restored, the test checks exact decoded sample counts, including
a one-sample source, and the final 400 samples' error against the input.
It uses real seekable MP3 files because FFmpeg pipe input omits end trimming.
The decoder selects the MP3 demuxer explicitly: FFmpeg 8.0.1 misidentifies the
1,152-sample 44.1 kHz chirp as VVC during automatic probing, while the MP3
demuxer decodes all 1,152 samples correctly.
FFmpeg is an optional verification tool; it is never shipped or used by the app.

The earlier 1.0.2 Chromium Music export regression (2026-10-24, preview on 4244)
measured 71.180000 seconds / 3,139,038 samples for both the WAV source and the
MP3 decoded through `AudioContext.decodeAudioData`; all three Music E2E cases
passed. The 44.1 and 48 kHz FFmpeg 50 ms cases decode to exactly 2,205 and 2,400
samples respectively; 1 / 1,151 / 1,152 / 1,153-sample inputs decode exactly too.

For the 1.0.5 upgrade, Chromium E2E was not rerun: this fresh worktree has no
production build or generated spreadsheet WASM, so it would require a full
office build. The rebuilt Music WASM is verified by Rust, Music and FFmpeg tests.
