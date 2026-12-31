<!-- SPDX-License-Identifier: Apache-2.0 -->

# Chinese G2P data and golden tests

Spec: [docs/spec/tts.md](../../../docs/spec/tts.md), section 3. Code: `packages/tts/src/g2p/zh/`.

## Data (`build.mjs`)

`node tools/tts/zh/build.mjs` downloads the pinned files below, checks each SHA-256 and writes
`packages/tts/files/zh/` (git-ignored; the `tts` pack), with the two licence files
(`LICENSE-jieba.txt`, `LICENSE-pypinyin.txt`). The output is deterministic.

| Source                                                 | Version                                                       | File                         | SHA-256                                                            | Licence                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [jieba](https://github.com/fxsjy/jieba)                | tag v0.42.1 (commit 1e20c89b66f56c9301b0feed211733ffaa1bd72a) | `jieba/dict.txt`             | `7197c3211ddd98962b036cdf40324d1ea2bfaa12bd028e68faa70111a88e12a8` | MIT (`LICENSE`, `18ba0984839f85853b29fadaf992f7dba8fd0ca0fbeae34de2b8735222dc7a37`)     |
| [pypinyin](https://github.com/mozillazg/python-pinyin) | tag v0.55.0 (commit f8a1794649e26b1bceec1dcf13ad01ab9a7df58a) | `pypinyin/phrases_dict.json` | `a45ff140a6b631ca9c82127b280a2f414e0aba6bb2824a0e9d1e77fff359c665` | MIT (`LICENSE.txt`, `1e6c90014b4912815c296ee64bb6f6280af47e6d4c5d80e86232dfc5defe764c`) |
| pypinyin                                               | tag v0.55.0                                                   | `pypinyin/pinyin_dict.json`  | `5f294c01e6c6c0a1c8e329c79335a3f8e0b27d06bf1de7a99244b765892d1e5b` | MIT (as above)                                                                          |

Where pypinyin's default data comes from (checked at the pinned submodule commits):

- `phrases_dict.json` is generated from
  [phrase-pinyin-data](https://github.com/mozillazg/phrase-pinyin-data) `pinyin.txt` at
  cee0ed6e6e4898580cafd2bd5e3723e20b214aa0 (MIT), which merges only its own `pinyin.txt` and
  `overwrite.txt`. Its `large_pinyin.txt` (merging CC-CEDICT, CC BY-SA, and the zdic sets) is
  not used, nor is pypinyin-dict.
- `pinyin_dict.json` is generated from [pinyin-data](https://github.com/mozillazg/pinyin-data)
  `pinyin.txt` at fa9761fff402f8560196b1ba085c437c52b56d7c (MIT), merged by `merge_unihan.py`
  from the Unicode Unihan readings (kHanyuPinyin, kXHC1983, kMandarin, kTGHZ2013,
  kHanyuPinlu) and the project's own overwrite files; its `zdic.txt` and `cc_cedict.txt` are
  not merged.

Output (2026-11-18):

| File          | Content                                                                                  | Raw bytes |   gzip -9 |
| ------------- | ---------------------------------------------------------------------------------------- | --------: | --------: |
| `dict.txt`    | jieba format, 100,000 lines: every one-character word and the most frequent longer words | 1,395,473 |   600,670 |
| `phrases.txt` | 47,111 phrase readings                                                                   | 1,350,775 |   494,099 |
| `chars.txt`   | 20,924 first readings, U+4E00 to U+9FFF                                                  |   211,049 |    84,095 |
| total         |                                                                                          | 2,957,297 | 1,178,864 |

## Traditional characters (`traditional.mjs`)

`node tools/tts/zh/traditional.mjs` writes `packages/tts/src/g2p/zh/traditional.json` (in git) from
OpenCC's characters in `packages/stt/data/zh-script.json` (Apache-2.0) and `dict.txt`: run it again
when either changes.

## Golden tests (`golden.py`, `cases.json`)

Development only. misaki (Apache-2.0) and its dependencies run in a local venv, never in the
product:

```bash
uv venv -p 3.12 ../tmp/tts-zh/venv
VIRTUAL_ENV=../tmp/tts-zh/venv uv pip install "misaki[zh,en]==0.9.4" \
  "en_core_web_sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"
JIEBA_CACHE_DIR=../tmp/tts-zh ../tmp/tts-zh/venv/bin/python -I tools/tts/zh/golden.py .
```

`golden.py` runs `ZHG2P(version="1.1")` with our data: jieba loads `dict.txt` and cuts without
HMM, misaki's `large_pinyin` load is switched off, so pypinyin uses its default data. It first
checks that every syllable in `phrases.txt` and `chars.txt` equals pypinyin's own, then writes
`packages/tts/tests/fixtures/g2p-zh.json`. English runs are read by misaki's English G2P (no
espeak fallback) and recorded per case, so the TypeScript test needs no English G2P.

A case in `cases.json` may differ from misaki on purpose, always with a `reason`: `as` gives the
reading our number rules produce (the expectation is misaki's output for it), `fix` replaces
parts of misaki's output (our yi rule, our polyphone readings). `--stock` compares the fixture
with stock misaki (full jieba dictionary with HMM, `large_pinyin`).
