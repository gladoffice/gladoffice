<!-- SPDX-License-Identifier: Apache-2.0 -->

# Kokoro v1.1-zh model preparation (text-to-speech)

Dev-time scripts that download Kokoro v1.1-zh (Apache-2.0), build the shipped ONNX variants,
check them in onnxruntime-web WASM and make listening samples. Nothing here runs in the app;
the outputs (models, samples, reports) live outside the repository, in `../tmp/tts-build/`.

## Model and provenance

- ONNX: `onnx-community/Kokoro-82M-v1.1-zh-ONNX`, revision
  `6cc0f0d2ebe369a68b0df87c2b65c1af8c0ac3e3` (pinned in `fetch.py`).
- Upstream PyTorch: `hexgrad/Kokoro-82M-v1.1-zh`, revision
  `01e7505bd6a7a2ac4975463114c3a7650a9f7218`; licence `apache-2.0`.
- Training data, quoted from the upstream model card: "This model is the result of a short
  training run that added 100 Chinese speakers from a professional dataset. The Chinese data
  was freely and permissively granted to us by [LongMaoData](https://www.longmaosoft.com/), a
  professional dataset company. Thank you for making this model possible." and "LongMaoData had
  no involvement in the crowdsourced synthetic English data."
- `fetch.py` writes `PROVENANCE.md` with the SHA-256 and size of every downloaded file.
- Voices: 103 files, float32 `[510, 1, 256]` (522,240 bytes each): `zf_*` (Chinese female),
  `zm_*` (Chinese male), and three English voices, all female: `af_maple`, `af_sol`, `bf_vale`.
  There is no English male voice in v1.1-zh.

## Graph interface (all variants)

- Inputs: `input_ids` int64 `[1, n]` (0 at both ends, n ≤ 512), `style` float32 `[1, 256]`
  (`voice[n - 2]`, the row for the phoneme count), `speed` float32 `[1]`.
- Outputs: `waveform` float32 `[samples]` at 24 kHz, and `duration` int64 `[n]`: frames per
  input token (pads included), after the speed division, rounding and clamping to at least 1.
  One frame is 600 samples (25 ms); `sum(duration) * 600 == samples` exactly (checked on
  native onnxruntime and in WASM). The upstream graph already has this output, so no
  durations edit is needed.
- The graph has two unseeded random nodes (`RandomUniformLike`, `RandomNormalLike`, the noise
  and phases of the harmonic source), so two runs of the same input differ slightly.

## Variants

| Name | What it is |
|---|---|
| `fp32` | upstream fp32 graph (reference) |
| `q8` | onnx-community's `model_quantized.onnx` (dynamic int8: ConvInteger, MatMulInteger, DynamicQuantizeLSTM) |
| `q4` | int4 weight-only, blocks of 32 (edit 2); computes in fp32 |
| `q4b64` | as `q4` with blocks of 64 (comparison) |
| `q8w` | int8 weight-only, blocks of 32 (comparison) |
| `q8-own` | `onnxruntime.quantization.quantize_dynamic` on fp32 (comparison; same size as `q8`) |
| `q4-mmnb` | `MatMulNBitsQuantizer` (int4, block 32) + dynamic int8 on the rest (comparison) |

Why not MatMulNBits: about 67 % of Kokoro's weights are Conv weights (219 MB of 325 MB fp32),
13 % LSTM, 8 % Gemm, and only 7 % MatMul, of which most is the ALBERT weights shared through
`Identity` nodes, which the quantizer skips. It converts 10 MatMuls and saves 2.3 MB over
`q8`. Weight-only int4 storage covers every large tensor instead.

## Graph edits

Every edit is applied by `build_variants.py`; ASSET-MODIFICATIONS.md lists them for the shipped files.

1. **Strip doc strings** (all variants). Every node's `doc_string` (the PyTorch exporter's
   Python stack traces, about 14 MB, including the exporter's local paths) is cleared.
   Metadata only; the computation is unchanged.
2. **Int4 weight-only storage** (`q4`, `q4b64`; `q8w` with int8). Every fp32 initializer with
   at least 4,096 elements (188 tensors, 81.0 M weights: Conv, ConvTranspose, LSTM, Gemm,
   MatMul, the embeddings) is replaced by:
   - a `uint8` tensor of packed 4-bit values (high nibble first), value = q + 8 with
     q in −8..7, flattened in C order and split into blocks of 32 consecutive weights;
   - an fp16 scale per block, symmetric, chosen per block from max|w|/7 × {1, 0.95, …, 0.75}
     for the smallest squared error;
   - a chain of opset-17 nodes that rebuilds the original tensor under its original name:
     `Cast(int32) → Div 16 / Mod 16 → Unsqueeze → Concat → Cast(float) → Sub 8 → Reshape
     [blocks, 32] → Mul(Cast(scale)) → Reshape [-1] → Slice → Reshape(original shape)`.
   Every input of that chain is constant, so onnxruntime's constant folding (from the
   `basic` graph optimisation level up; the default is `all`) computes the fp32 weights once at session creation; the
   network then runs exactly as fp32 (same kernels, same memory, longer session creation).
   No contrib ops, no int4 tensor type, no opset change.

`build_variants.py q4` is deterministic: two runs into fresh folders gave the same file
(47,321,472 bytes, SHA-256 `c21ad4b42ac5636afae1154b8813368c560dcfe73fb7dd4d735f2eaaae7da25b`, with
onnx 1.23.2 and numpy 2.x; another onnx version may serialise differently).

No edit was needed for WASM: all variants load and run in onnxruntime-web 1.31.1
(`ort.wasm.min.mjs`, `ort-wasm-simd-threaded.wasm`) with the wasm execution provider.

## Reproduce

```bash
B=../tmp/tts-build            # relative to the repository root; any empty folder
python3 -I tools/tts/model/fetch.py $B                       # downloads + PROVENANCE.md
uv venv -p 3.12 $B/venv
uv pip install --python $B/venv/bin/python "misaki[zh,en]" onnx onnx_ir onnxruntime numpy brotli \
  "en_core_web_sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"
$B/venv/bin/python -I tools/tts/model/phonemize.py $B        # misaki G2P -> jobs/sentences.json
$B/venv/bin/python -I tools/tts/model/build_variants.py $B fp32 q8 q4 q4b64 q8w q8-own q4-mmnb
$B/venv/bin/python -I tools/tts/model/analyze_native.py $B quality   # durations, hop, variants vs fp32
$B/venv/bin/python -I tools/tts/model/analyze_native.py $B voices    # voice proxies
$B/venv/bin/python -I tools/tts/model/sizes.py $B                    # raw / gzip -9 / Brotli
mkdir -p $B/samples $B/wasm-raw
TMPDIR=~/.cache/gladoffice-e2e-tmp node tools/tts/model/web/run.mjs $B <free-port> run1 fp32,q8,q4 --save
```

`web/run.mjs` serves the model folder, the repo's `node_modules/onnxruntime-web/dist` and
`web/page.mjs` with COOP/COEP (threads need cross-origin isolation), and drives one headless
Chromium through Playwright. With `--save` it writes the listening samples: 16-bit WAV,
peak-normalised to −1 dBFS, silence beyond 150 ms trimmed at both ends.

misaki, spaCy and espeak-ng are used here at dev time only and are never shipped.
Tokenisation follows kokoro: phoneme characters mapped through the upstream `config.json`
vocab (unknown characters dropped), at most 510 ids, 0 added at both ends.
