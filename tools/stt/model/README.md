<!-- SPDX-License-Identifier: Apache-2.0 -->

# Whisper and Silero VAD model preparation (speech to text)

Dev-time scripts that download Whisper and Silero VAD at pinned revisions, export the two
Whisper graphs `@gladoffice/stt` runs, and quantise them. Nothing here runs in the app; the
work folders live outside the repository (`../tmp/stt/`). Spec: `docs/spec/stt.md`.

## Sources and provenance (pinned in `fetch.py`)

- Whisper checkpoints from OpenAI's own URLs (the folder name is the file's SHA-256):
  `base.pt` `ed3a0b6b…6e34e`, `small.pt` `9ecf7799…1e794`, `large-v3-turbo.pt`
  `aff26ae4…2a19a`. Code and weights MIT (`LICENSE-whisper.txt`, openai/whisper at
  `86098128c0b4f24f0e2aa2994de830614b474227`). Training data: undisclosed web audio (680k
  hours for v2, about 5M hours with pseudo-labels for v3); accepted by the owner, 2026-12-10.
- `multilingual.tiktoken` (the vocabulary, shipped as `vocab.tiktoken`) and `mel_filters.npz`
  (test reference only) from the same commit; the alignment heads (`ALIGNMENT_HEADS`) copied
  from its `whisper/__init__.py`.
- Silero VAD v6 `silero_vad.onnx` (shipped as `vad.onnx`, unchanged) and its MIT licence,
  snakers4/silero-vad at `446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4`.

## Graph interface (`export.py`)

Our own PyTorch modules load the checkpoint's state dict (no whisper package) and export
opset 17 with the TorchScript exporter:

- `encoder.onnx`: `mel` float32 `[1, n_mels, 3000]` → `cross_k`, `cross_v` float32
  `[layers, 1, 1500, d]`: every decoder layer's cross-attention keys and values, computed once
  per window instead of once per token.
- `decoder.onnx`: `tokens` int64 `[1, n]`, `self_k`, `self_v` `[layers, 1, past, d]` (past 0
  for a fresh sequence), `cross_k`, `cross_v` → `logits` `[1, n_vocab]` (the last token
  only), `new_self_k`, `new_self_v` `[layers, 1, past + n, d]`, `alignment` `[heads, n, 1500]`:
  the alignment heads' attention logits (q and k each scaled by d_head^-0.25, as Whisper's
  timing code reads them).
- `config.json`: the dimensions the runtime needs.

`quantize.py … int8`: onnxruntime's dynamic int8 quantisation of MatMul, Gather and Conv
weights (the shipped web and CPU variant). `fp16` is for the desktop GPU path (batch 2; needs
`onnxconverter-common` at dev time).

## Make the files

```bash
W=../tmp/stt
python3 -I tools/stt/model/fetch.py $W/dl base small
for m in base small; do
  python3 -I tools/stt/model/export.py $W/dl $W/onnx $m
  python3 -I tools/stt/model/quantize.py $W/onnx/$m $W/q8/$m int8
  mkdir -p packages/stt/files/$m
  for f in encoder.onnx decoder.onnx config.json; do
    gzip -9nc $W/q8/$m/$f > packages/stt/files/$m/$f.gz
  done
done
gzip -9nc $W/dl/multilingual.tiktoken > packages/stt/files/vocab.tiktoken.gz
gzip -9nc $W/dl/silero_vad.onnx > packages/stt/files/vad.onnx.gz
cp $W/dl/LICENSE-whisper.txt $W/dl/LICENSE-silero-vad.txt packages/stt/files/
python3 -I tools/stt/model/golden.py $W/dl packages/stt/tests/fixtures/mel.json   # test reference
```

The desktop app's larger model (docs/spec/stt.md, 11) goes to the `larger` pack instead:

```bash
W=../tmp/stt; OUT=packages/cutout/larger/turbo
python3 -I tools/stt/model/fetch.py $W/dl large-v3-turbo
python3 -I tools/stt/model/export.py $W/dl $W/onnx large-v3-turbo
python3 -I tools/stt/model/quantize.py $W/onnx/large-v3-turbo $W/q8/large-v3-turbo int8
mkdir -p $OUT
for f in encoder.onnx decoder.onnx config.json; do gzip -9nc $W/q8/large-v3-turbo/$f > $OUT/$f.gzip; done
gzip -9nc $W/dl/multilingual.tiktoken > $OUT/vocab.tiktoken.gzip
gzip -9nc $W/dl/silero_vad.onnx > $OUT/vad.onnx.gzip
cp $W/dl/LICENSE-whisper.txt $W/dl/LICENSE-silero-vad.txt $OUT/
```

Turbo's fp32 encoder is about 2.5 GB, over the 2 GB one ONNX file can hold. The exporter then writes
its weights as separate files beside `encoder.onnx` (external data), and `quantize.py` reads them
from there because it is given the path, never the model's bytes. The int8 graphs are one file each.

The files are gzipped here, once: a third smaller, and the build only cuts them into pieces.
Then the pack (group `stt`) is made and published: `node tools/packs/packs.mjs pack --tag
assets-YYYYMMDDstt`, then `node tools/packs/packs.mjs upload --run`, and `packs.json`
committed.

## Sizes

| Model | encoder (int8) | decoder (int8) | gzip, both | first download (with VAD, vocabulary) |
| ----- | -------------- | -------------- | ---------- | ------------------------------------- |
| base  | 26.3 MB        | 75.8 MB        | 67.7 MB    | 70.0 MB                               |
| small | 106.4 MB       | 180.1 MB       | 189.0 MB   | 191.3 MB                              |
| turbo | 657.9 MB       | 225.6 MB       | 535.7 MB   | 538.0 MB                              |

A first use in a browser also downloads the WebAssembly runtime when nothing else has (14.8 MB,
3.8 MB with gzip).

The decoder holds the token embedding twice (int8 Gather for the input, int8 MatMul for the
logits, 26.6 M weights each in base); one shared copy would save about 26 MB (batch 2).

## Measured (2026-12-10, reference machine, 20 threads, load 8–11)

Node 24, onnxruntime-web 1.31.1 WebAssembly (the CLI's path), a 76 s file (English, 3 s
silence, Chinese, 3 s silence, English; our own TTS voice), three runs after the first open:

| Model | seconds (runs)     | real-time factor |
| ----- | ------------------ | ---------------- |
| base  | 10.6, 9.5, 10.7    | 0.12–0.14        |
| small | 32.8\*, 29.2, 29.2 | 0.38–0.43        |

\* first run, sessions opening included.

- Text: English word-perfect on both; Chinese close (base: two homophone slips in a
  minute, such as "park" written as "era"; small fewer), punctuation fullwidth after the script pass.
- Word times against the TTS voice's own (English, 72 of 76 words matched): starts a median
  130–150 ms early, ends 105–120 ms early, on fp32 and int8 alike, so it is Whisper's DTW
  itself, not the quantisation. Captions appear slightly early, which reads fine; the karaoke
  colours lead by about a tenth of a second. Calibrate on real recordings in batch 2.
- Not measured in batch 1: Chromium WebAssembly and WebGPU (no browser runs on the shared
  machine), native CPU and CUDA (the native branch's app is not built in this batch), turbo.

## Measured (2026-12-31, real speech, 4 threads)

Common Voice recordings (CC0), 60 a language, the language given. Errors are words, in Chinese
characters, after case and punctuation are taken out. Turbo ran in the desktop app's addon, base
and small in WebAssembly, Cohere Transcribe 2 Nano (Apache-2.0, 450M parameters) from its maker's
float32 weights in PyTorch. Any of them may have seen Common Voice in training.

|                                                        | base        | small       | turbo       | Nano       |
| ------------------------------------------------------ | ----------- | ----------- | ----------- | ---------- |
| English, errors                                        | 30.6 %      | 19.5 %      | 11.9 %      | 12.3 %     |
| Chinese, errors                                        | 30.3 %      | 20.3 %      | 14.1 %      | 8.4 %      |
| German, errors                                         | 29.6 %      | 13.8 %      | 4.2 %       | 2.5 %      |
| seconds a phrase (median of 12, load 12–14)            | 3.0         | 7.7         | 6.4         | 0.9        |
| the same in Electron (load about 15)                   | 1.6         | 5.8         | 4.2         |            |
| word starts early, English and Chinese (our TTS voice) | 137, 140 ms | 126, 133 ms | 128, 155 ms | 71, 103 ms |

Turbo's first phrase takes about 15 s, its opening included. An hour of a public-domain reading took
29 minutes. Nano knows 14 languages, seven fewer than the interface; its int8 graphs do not exist
yet, so its errors and speed after quantisation are not known.
