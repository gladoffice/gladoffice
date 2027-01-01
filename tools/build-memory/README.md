# Build memory harness

One instrumented `bun run build:web` for finding what the web build's memory goes to
(docs/spec/architecture.md, Build and hosting; the TODO item "Build memory"). It runs Vite's
own build with the same config and output, plus:

- `/usr/bin/time -v` (peak resident memory) and a process-tree sampler (`tree.jsonl`),
- a memory log every 2 seconds with the build phase (`mem.jsonl`, `preload.mjs`),
- heap sampling profiles of the live objects as the heap grows (`heap-*.json`),
- every plugin's hooks timed (`plugins.json`) and the loaded modules by package
  (`modules.json`, `modules.tsv`, with `BM_STOP=buildEnd`),
- each loaded module's characters and how many of them the output has (`kept.tsv`), and how many
  modules of the finished worker builds are still in memory (`build.log`).

`BM_NODE_FLAGS=--trace-gc` adds V8's collections to `build.log`. Resident memory far above
`heapTotal` is mostly V8's `pooled` pages there: freed, but not given back.

```bash
# one build, about 25 minutes (the last ten are the static output's compression)
BUILD_MEM_OUT=../tmp/build-memory flock ../tmp/build.lock nice -n 10 tools/build-memory/run.sh <label> [heap_mb]
# only the module loading, about 8 minutes: stops when Rollup has loaded every module, after a
# full GC (the line `[bm] main loaded` in build.log: the live graph, no garbage)
BM_STOP=buildEnd BUILD_MEM_OUT=../tmp/build-memory flock ../tmp/build.lock nice -n 10 tools/build-memory/run.sh <label>
node tools/build-memory/report.mjs ../tmp/build-memory/<label> [heap-profile.json]
```

Needs 12 GB of free memory. Run it under the shared build lock like any build.

What it showed on 2026-11-28 (fix/b39-integration `a9dc1c4dfc`, 12 GiB heap): Rollup keeps the
syntax tree of every loaded module until the build is written, so the peak is the live module graph
(5.95 GiB for 43,192 modules and 192 M characters) plus what writing adds (Vite's size table
gzipped everything at once, 0.4 GiB); the 39 worker builds are 5,000 more modules and are freed
as each finishes. What the build loads is what costs memory: it loaded 22,500 lucide icon modules
(12 packages x 1,869), the 55 M characters of the dev-only template loaders and the 13 M characters
of `@fluentui/react-icons`' sized icons for nothing. Peak resident 8,753,584 KB before, 7,304,808 KB
after (docs/spec/architecture.md, Build memory). Look at `modules.json` for the next such group.

What it showed on 2027-01-01 (beta/line-1230 `81ab765405`, 12 GiB heap, all packs fetched), GiB
resident at most by phase, and the build's peak from `time.txt`:

|        | load | render | generate | after the bundle | peak  |
| ------ | ---- | ------ | -------- | ---------------- | ----- |
| before | 7.62 | 8.67   | 9.12     | 9.93             | 10.00 |
| after  | 6.54 | 7.62   | 7.65     | 2.97             | 7.71  |

The heap is 5.8 GiB once all modules are loaded and 6.5 after tree-shaking (16,170 modules, 125 M
characters, some 13 M syntax nodes). Nothing large is loaded for nothing (3,322 modules with
6.8 M characters are not in the output), and no package has more than a tenth of the nodes, so what
was taken out is what lay beside the modules: the AI models' bytes, source maps, the static pages'
strings, and the modules themselves after the bundle was written. A garbage collection that moved
objects together left 2.5 GiB of emptied pages in one build, hence `--no-compact`. Two builds
of the base differed by 0.6 GiB in the generate phase, as V8's collections fall differently.
