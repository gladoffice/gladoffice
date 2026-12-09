// SPDX-License-Identifier: Apache-2.0
// The modelled first-open time of each editor (quality.md, Budgets, First-open time):
// time ≈ depth × RTT + transfer ÷ bandwidth + JavaScript × parse cost, on a reference profile.
import { kindBuild } from '../../apps/web/src/shell-registry.ts'

/**
 * The reference profile (quality.md, Budgets, First-open time): Lighthouse's mobile preset
 * ("Slow 4G": 150 ms RTT, 1,638.4 kbit/s down; github.com/GoogleChrome/lighthouse,
 * docs/throttling.md) and 1 ms per 10 KB of JavaScript to parse and compile on a mid-range
 * phone (owner's reference, 2026-11-21; V8 streams and compiles off the main thread,
 * v8.dev/blog/cost-of-javascript-2019). HTTP/2 or 3 (Cloudflare): requests of one level
 * share the round trip and the bandwidth.
 */
export const REFERENCE_PROFILE = Object.freeze({
  rttMs: 150,
  bytesPerSecond: 1_638_400 / 8,
  parseMsPerByte: 1 / 10_000,
})

/** the list the shell reads before it downloads an opening (prefetch.ts, getOpeningList) */
export const openingList = (kind) => `editor-opening/${kind}.json`

/**
 * quality.md (Budgets, First-open time): each kind's modelled first open, in ms
 * (`firstOpenMs` of each kind in apps/web/src/shell-registry.ts); undefined for a kind not
 * yet measured.
 */
export const FIRST_OPEN_MS = Object.fromEntries(
  Object.entries(kindBuild).map(([kind, build]) => [
    kind,
    'firstOpenMs' in build ? build.firstOpenMs : undefined,
  ]),
)

/**
 * Vite's manifest (`dist/.vite/manifest.json`) as output files: each chunk's static imports
 * (its stylesheets among them, which Vite's preload list loads with it) and its import()s.
 */
export function manifestGraph(viteManifest) {
  const fileOf = (key) => viteManifest[key]?.file
  const graph = new Map()
  for (const entry of Object.values(viteManifest))
    graph.set(entry.file, {
      imports: [...(entry.imports ?? []).map(fileOf).filter(Boolean), ...(entry.css ?? [])],
      dynamicImports: (entry.dynamicImports ?? []).map(fileOf).filter(Boolean),
    })
  return graph
}

function visitStaticImports(files, graph, visit) {
  const pending = [...files]
  while (pending.length) {
    const file = pending.pop()
    if (visit(file)) pending.push(...(graph.get(file)?.imports ?? []))
  }
}

/** The files and everything they statically import, including CSS. */
export function staticClosure(files, graph) {
  const closure = new Set()
  visitStaticImports(files, graph, (file) => {
    if (closure.has(file)) return false
    closure.add(file)
    return true
  })
  return closure
}

/**
 * The network levels of an opening, as the browser loads it: level 1 is its opening list;
 * the shell then fetches `batch` all at once (prefetch.ts, downloadEditor: by default the
 * whole opening list), level 2, and starts the editor when they are in. A static import the
 * batch misses is fetched when its importer is imported, one level later, with its own
 * static imports (Vite's preload list); an import() of a file of the opening fetches it
 * once its importer has run, that is one level after the last of the importer's static
 * imports. An import() of a file outside the opening is a part loaded on use, off the path.
 */
export function openingLevels(opening, graph, batch = opening) {
  const onPath = new Set(opening)
  const levels = new Map()
  const imports = (file) => graph.get(file)?.imports ?? []
  // a file and the static imports it brings along, at one level
  const assign = (file, level) => {
    visitStaticImports([file], graph, (next) => {
      if (levels.has(next)) return false
      levels.set(next, level)
      return true
    })
  }
  const batched = [...new Set(batch)].filter((file) => onPath.has(file))
  for (const file of batched) levels.set(file, 2)
  for (const file of batched) for (const dep of imports(file)) assign(dep, 3)
  // the level at which a file can run: its own and that of every static import
  const ready = (file, seen = new Set()) => {
    if (seen.has(file)) return 0
    seen.add(file)
    return Math.max(levels.get(file) ?? 0, ...imports(file).map((dep) => ready(dep, seen)))
  }
  // the import()s on the path, earliest first
  for (;;) {
    let best
    for (const file of levels.keys())
      for (const target of graph.get(file)?.dynamicImports ?? [])
        if (onPath.has(target) && !levels.has(target)) {
          const level = ready(file) + 1
          if (!best || level < best.level) best = { target, level }
        }
    if (!best) break
    assign(best.target, best.level)
  }
  return { depth: levels.size ? Math.max(...levels.values()) : 0, levels }
}

/**
 * One opening under the reference profile: its depth, its files (`requests`, its opening
 * list `list` not counted), the Brotli bytes on the wire (`transfer`, the list's included:
 * files of one level share the bandwidth, so they add up), the JavaScript to parse (`js`,
 * uncompressed) and the modelled time in whole ms. `sizeOf(file)` gives `{ brotli, raw }`.
 */
export function modelFirstOpen(
  list,
  opening,
  graph,
  sizeOf,
  batch = opening,
  profile = REFERENCE_PROFILE,
) {
  const { depth, levels } = openingLevels(opening, graph, batch)
  const files = [...levels.keys()]
  const transfer = [list, ...files].reduce(
    (total, file) => total + (sizeOf(file)?.brotli ?? 0),
    0,
  )
  const js = files
    .filter((file) => /\.m?js$/.test(file))
    .reduce((total, file) => total + (sizeOf(file)?.raw ?? 0), 0)
  const ms = Math.round(
    depth * profile.rttMs +
      (transfer / profile.bytesPerSecond) * 1000 +
      js * profile.parseMsPerByte,
  )
  return { depth, requests: files.length, transfer, js, ms }
}

/**
 * The models of every opening in editor-preload.json, by kind, from the sizes of
 * gladoffice-build.json (each kind's opening list among them). They take the Brotli sizes measured with the chunk hashes
 * normalised, so new hashes for the same code never move a time budget (architecture.md,
 * Compressed sizes).
 */
export function firstOpenModels(preload, graph, report) {
  const sizes = new Map(report.sizes.map((entry) => [entry.file, entry]))
  const sizeOf = (file) => ({
    brotli: sizes.get(file)?.brotli ?? 0,
    raw: sizes.get(file)?.raw ?? 0,
  })
  return Object.fromEntries(
    Object.entries(preload.opening ?? {}).map(([kind, files]) => [
      kind,
      modelFirstOpen(openingList(kind), files, graph, sizeOf),
    ]),
  )
}

/**
 * Each editor's first open within its time budget (quality.md, Budgets, First-open time); the
 * number of requests is reported, never a failure.
 */
export function firstOpenTimeErrors(models, budgets = FIRST_OPEN_MS) {
  const errors = []
  for (const [kind, model] of Object.entries(models)) {
    const budget = budgets[kind]
    if (budget === undefined)
      errors.push(
        `${kind} has no first-open time budget: measure it and set firstOpenMs in apps/web/src/shell-registry.ts.`,
      )
    else if (model.ms > budget)
      errors.push(`${kind} first open is modelled at ${model.ms} ms, over ${budget} ms.`)
  }
  return errors
}

/** One line of the build's summary for a kind's first open. */
export function firstOpenLine(kind, model, budget) {
  return `${kind} first open: ${model.ms} ms modelled (budget ${budget ?? 'none'} ms), depth ${model.depth}, ${model.requests} files, ${(model.transfer / 1024).toFixed(1)} KiB Brotli, ${(model.js / 1024).toFixed(0)} KiB JavaScript.`
}
