<!-- SPDX-License-Identifier: Apache-2.0 -->

# Fuzz smoke run

`node tools/fuzz-smoke.mjs` opens mutated copies of small repository fixtures with the
parser the app uses for each kind, one case per Node process with a time and memory
limit, and reports hangs, memory blow-ups, crashes and throws outside the open call
(docs/spec/quality.md, Malformed files).

```bash
node tools/fuzz-smoke.mjs                         # every kind, about 700 cases
node tools/fuzz-smoke.mjs --kinds tiff,eml,archive --report /path/out.json
```

Options: `--kinds a,b`, `--random N` (byte-flip cases per seed, default 6), `--seed N`
(the cases are the same for the same seed), `--jobs N` (default 4), `--timeout S`
(default 30), `--rss MiB` (default 2048, Linux), `--report file`, `--keep`.

- `fuzz-smoke.mjs` holds the seeds (`SEEDS`) and the mutations: generic byte damage for
  every kind, then structure-aware cases per kind (zip, PDF, XML, JSON, Markdown, HTML,
  CSV, MIDI, ABC, tar and gzip bombs, fonts, MIME, iCalendar, vCard, notebooks, PSD,
  TIFF, HEIF, TGA; on `beta` also 3D models, SVG, Lottie and dotLottie, HyperFrames).
- The SVG editor's and the HyperFrames import's openers run in jsdom: its HTMLCollection
  and its HTML parser (no nesting cap) are far slower than a browser's, so a hang there
  on many or deeply nested elements needs a browser check before it counts.
- `open.mjs` opens one file the way the app does (`OPENERS`); it is bundled with the CLI's
  esbuild and run once per case.
- Add a kind: a seed in `SEEDS`, an opener in `OPENERS`, and its mutations in
  `mutations()`.

Run it only under the shared machine's load gate (1-minute load under 30, at least 12 GB
free): bombs are generated in memory and four cases run at once. It is not part of
`test:all`; every finding it makes becomes a unit test of its own.
