<!-- SPDX-License-Identifier: Apache-2.0 -->

# English G2P data and golden set

Spec: [docs/spec/tts.md](../../../docs/spec/tts.md), section 4. Runtime code:
`packages/tts/src/g2p/en/`.

## Lexicon (`build.mjs`)

`node tools/tts/en/build.mjs [--cache <dir>]` downloads CMUdict, checks it and writes
`packages/tts/files/en/` (git-ignored, pack group `tts`):

- `lexicon.txt`: one `word code` line per word, sorted; the code is one character per
  ARPAbet phone (`packages/music-core/src/sing/arpabet.ts`). Only the first pronunciation of each
  word is kept (a few words take CMUdict's second one, `PREFER` in the script), and every
  word that a regular inflection of a shorter entry already reads the same is dropped
  (`derive`, the same code the runtime uses).
- `LICENSE-cmudict.txt`: CMUdict's licence, kept with the data.

Source (BSD-2-Clause style licence, Carnegie Mellon University):

| File           | URL                                                                                                         | SHA-256                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `cmudict.dict` | `https://raw.githubusercontent.com/cmusphinx/cmudict/74790861f652b15e4ac49015a90074ad62a27690/cmudict.dict` | `81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22` |
| `LICENSE`      | `https://raw.githubusercontent.com/cmusphinx/cmudict/74790861f652b15e4ac49015a90074ad62a27690/LICENSE`      | `bd4ce8e44170a5f9f481310ca85c51de3c4f851a65e679b40e603b143bd3542a` |

Commit `74790861f652b15e4ac49015a90074ad62a27690` (2025-10-24). Sizes (2026-11-18): 126,037
words, 95,499 kept; `lexicon.txt` 1,442 KiB, 613 KiB gzipped.

No misaki dictionary (us_gold, us_silver) and no Kitten `cmu_misaki_us.json` is used: the
ARPAbet to misaki mapping, the function-word forms and the other tables are our own code.

## Golden set (`golden.py`)

`golden-sentences.txt` holds the sentences; `golden.py` (development time only) runs misaki
0.9.4 (`en.G2P(trf=False, british=False)` with its espeak-ng fallback) on them and writes
`packages/tts/tests/fixtures/g2p-en.json`. Setup and command are in the script's docstring;
run it with `python -I` from a venv outside the repository. Neither misaki nor espeak-ng is
shipped. `packages/tts/tests/g2p-en.test.ts` compares word by word and records the shares.
