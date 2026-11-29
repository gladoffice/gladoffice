# Build memory harness

One instrumented `bun run build:web` for finding what the web build's memory goes to
(docs/spec/architecture.md, Build and hosting; the TODO item "Build memory"). It runs Vite's
own build with the same config and output, plus:

- `/usr/bin/time -v` (peak resident memory) and a process-tree sampler (`tree.jsonl`),
- a memory log every 2 seconds with the build phase (`mem.jsonl`, `preload.mjs`),
- heap sampling profiles of the live objects as the heap grows (`heap-*.json`),
- every plugin's hooks timed (`plugins.json`) and the loaded modules by package
  (`modules.json`, `modules.tsv`, with `BM_STOP=buildEnd`).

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
