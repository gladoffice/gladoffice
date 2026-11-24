<!-- SPDX-License-Identifier: Apache-2.0 -->

# tools/corpus

The opt-in corpus sweeps over real files (`docs/spec/architecture.md` › Corpus round trips).

- `corpus.mjs`: shared helpers of the sweeps (file walk, time limits, progress, package checks,
  the report). The sweeps read `CORPUS_DIRS`, `CORPUS_LIMIT`, `CORPUS_REPORT` and
  `CORPUS_PROGRESS`; see its header.
- `fetch.mjs` (`bun run corpus:fetch`): fetches the real-file corpus listed in
  `fixtures/corpus/MANIFEST.tsv` into `fixtures/corpus/` (`fixtures/corpus/README.md`).
- `sweep.mjs` (`bun run corpus:sweep <docs|sheets|pdf>`): runs one sweep over `CORPUS_DIRS`,
  or over `fixtures/corpus` when `CORPUS_DIRS` is not set. The plain `vitest` runs of the
  apps stay opt-in: without `CORPUS_DIRS` their corpus tests are skipped.

Tests: `node --test tools/tests/corpus-fetch.test.mjs tools/tests/corpus-roundtrip.test.mjs`.
