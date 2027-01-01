// SPDX-License-Identifier: Apache-2.0
// editor-preload.json (docs/spec/shell.md, Opening; No editor before the first open; Idle
// preload of the main editors): each editor's files, those its opening waits for, the lazy
// parts an opened editor fetches while idle and those it loads on first use, with sizes.
import type { OutputBundle, OutputChunk } from 'rollup'
import { findSourceChunk, hasLazyProvenance } from './chunk-graph'
import { chunksFor } from './bundle-files'
import { editorSources } from './build-env'
import {
  workerImportGraph,
  workerModuleGraph,
  workerScriptFiles,
  type ModuleImports,
} from './capture-worker-graph'
import {
  kindBuild,
  type AfterOpenRule,
  type KindBuild,
  type WorkerOnUseRule,
} from '../src/shell-registry'
import { saveCode, savedFormats, type KindSaves } from '../src/save-code'

/** each kind's likely parts after its opening (src/shell-registry.ts, `likelyAfterOpen`) */
const likelyAfterOpen: Record<string, AfterOpenRule[]> = Object.fromEntries(
  Object.entries(kindBuild as Record<string, KindBuild>).flatMap(([kind, build]) =>
    build.likelyAfterOpen ? [[kind, build.likelyAfterOpen]] : [],
  ),
)
/** each kind's worker scripts started on use (src/shell-registry.ts, `workersOnUse`) */
const workersOnUse: Record<string, WorkerOnUseRule[]> = Object.fromEntries(
  Object.entries(kindBuild as Record<string, KindBuild>).flatMap(([kind, build]) =>
    build.workersOnUse ? [[kind, build.workersOnUse]] : [],
  ),
)
/** each kind's kept worker parts (src/shell-registry.ts, `workerPartsOnUse`) */
const workerPartsOnUse: Record<string, AfterOpenRule[]> = Object.fromEntries(
  Object.entries(kindBuild as Record<string, KindBuild>).flatMap(([kind, build]) =>
    build.workerPartsOnUse ? [[kind, build.workerPartsOnUse]] : [],
  ),
)
/** each kind's parts loaded on first use (src/shell-registry.ts, `onUseAfterOpen`) */
const onUseAfterOpen: Record<string, AfterOpenRule[]> = Object.fromEntries(
  Object.entries(kindBuild as Record<string, KindBuild>).flatMap(([kind, build]) =>
    build.onUseAfterOpen ? [[kind, build.onUseAfterOpen]] : [],
  ),
)

/** a pattern's top-level alternatives: `a|(?:b|c)` → `a`, `(?:b|c)` (escapes and classes kept) */
function alternatives(pattern: RegExp): RegExp[] {
  const parts: string[] = []
  let depth = 0
  let inClass = false
  let start = 0
  const source = pattern.source
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (char === '\\') i++
    else if (inClass) inClass = char !== ']'
    else if (char === '[') inClass = true
    else if (char === '(') depth++
    else if (char === ')') depth--
    else if (char === '|' && depth === 0) {
      parts.push(source.slice(start, i))
      start = i + 1
    }
  }
  parts.push(source.slice(start))
  // without g or y, whose lastIndex would make test() skip ids
  return parts.map((part) => new RegExp(part, pattern.flags.replace(/[gy]/g, '')))
}

/**
 * The preload rules of the editors in this build (`kinds`) with a top-level alternative that
 * matches none of `moduleIds` (every module of the page's chunks and of the workers, as
 * `/`-separated paths), one message each (docs/spec/shell.md, Idle preload of the main
 * editors). An alternative naming a switched-off editor's folder (`/apps/svg/`) is skipped.
 */
export function deadPreloadRules(
  moduleIds: string[],
  kinds: string[] = Object.keys(editorSources),
  builds: Record<string, Partial<KindBuild>> = kindBuild,
): string[] {
  const off = (alternative: RegExp) => {
    const app = /\\\/apps\\\/([\w-]+)\\\//.exec(alternative.source)?.[1]
    return !!app && app in kindBuild && !kinds.includes(app)
  }
  return kinds.flatMap((kind) =>
    (['likelyAfterOpen', 'onUseAfterOpen', 'workerPartsOnUse'] as const).flatMap((list) =>
      (builds[kind]?.[list] ?? []).flatMap(({ module, why }) =>
        alternatives(module)
          .filter((part) => !off(part) && !moduleIds.some((id) => part.test(id)))
          .map((part) => `${kind} ${list} rule "${why}": ${part.source} matches no module`),
      ),
    ),
  )
}

/**
 * What each kind's save code (`saveCode`) is in and loads: `files`, those its offline list
 * (`editorAssets`) holds, and `missing`, one message for each it does not, since a save without
 * its part is refused, and for each format (`formatsOf`) no entry names, or an entry names and
 * the kind does not write (docs/spec/shell.md, Idle preload of the main editors). `imports`: what
 * each module imports; `modules`: those of each chunk, a worker's under `worker:`;
 * `workerImports`: the chunks each worker chunk imports. Page and workers have copies of their
 * own, so each is asked for its own; a module a worker runs is the page's too only for when that
 * worker fails. What a start or a part imports counts with its own parts, but not on the page a
 * module of the opening's files (`openingAssets`): those load parts for every command, so one
 * that loads some for a save is a start itself. A start or an exception (`leaves`, `idle`) that
 * has left the build is in `missing` too; an `idle` part is asked for like any, but not in `files`.
 */
export function saveParts(
  imports: Record<string, ModuleImports>,
  modules: Record<string, string[]>,
  workerImports: Record<string, string[]>,
  editorAssets: Record<string, string[]>,
  openingAssets: Record<string, string[]>,
  kinds: string[] = Object.keys(editorSources),
  saves: Record<string, KindSaves> = saveCode,
  formatsOf = savedFormats,
): { files: Record<string, Set<string>>; missing: string[] } {
  const isWorker = (file: string) => file.startsWith('worker:')
  const page = new Set(Object.keys(modules).filter((file) => !isWorker(file)))
  /** the files each module is in */
  const holders = new Map<string, string[]>()
  for (const [file, ids] of Object.entries(modules))
    for (const id of ids) holders.set(id, [...(holders.get(id) ?? []), file])
  // a Set gives a loop also what is added meanwhile
  const reached = (start: string[], next: (one: string) => readonly string[] | undefined) => {
    const seen = new Set(start)
    for (const one of seen) for (const other of next(one) ?? []) seen.add(other)
    return seen
  }
  const files: Record<string, Set<string>> = {}
  const missing = kinds.flatMap((kind) => {
    const needed = (files[kind] = new Set<string>())
    const kept = (file: string) => editorAssets[kind]!.includes(file.replace(/^worker:/, ''))
    const opened = (openingAssets[kind] ?? []).flatMap((file) => modules[file] ?? [])
    const own = saves[kind]
    if (!own) return []
    const { starts, leaves = {} } = own
    const idle = own.idle?.modules ?? {}
    const named = [...own.formats, ...Object.keys({ ...own.online, ...own.never })]
    const formats = formatsOf(kind)
    const gaps = [
      ...formats.filter((format) => !named.includes(format)).map((f) => `${f} has no start`),
      ...named.filter((format) => !formats.includes(format)).map((f) => `${f} is not written`),
    ].map((gap) => `${gap} (apps/web/src/save-code.ts)`)
    const gone = [...starts, ...Object.keys({ ...leaves, ...idle })]
      .filter((id) => !holders.has(id))
      .map((id) => `${id} is no module of the build`)
    const walk = (from: string, within: Set<string>, known: Set<string>, all = true): string[] => {
      const messages: string[] = []
      const follow = (start: string) =>
        reached([start], (at) => imports[at]?.still.filter((next) => !known.has(next)))
      const walked = follow(from)
      const holding = (id: string) => (holders.get(id) ?? []).filter((file) => within.has(file))
      for (const at of walked) {
        // a module the build left out loads nothing
        if (!holding(at).length) continue
        for (const part of imports[at]?.lazy ?? []) {
          if (part in leaves || (!all && part in idle)) continue
          const built = holding(part)
          const held = built.filter(kept)
          if (!all) for (const file of held) needed.add(file)
          if (built.length && !held.length)
            messages.push(`${at} loads ${part} (${built.join(', ')})`)
          else if (!known.has(part)) for (const next of follow(part)) walked.add(next)
        }
      }
      // once more for the files the first edit fetches, without the idle parts
      if (all) walk(from, within, known, false)
      return messages
    }
    const lines = starts.flatMap((from) => {
      const built = holders.get(from) ?? []
      const copies = built.filter(kept)
      if (!copies.length) return built.length ? [`${from} is not kept`] : []
      const workers = copies.filter(isWorker)
      for (const file of workers.length ? workers : copies) needed.add(file)
      if (!workers.length) return walk(from, page, new Set([...opened, ...starts]))
      const loads = (file: string) => workerImports[file]?.map((f) => `worker:${f}`)
      return workers.flatMap((file) => walk(from, reached([file], loads), new Set(starts)))
    })
    return [...gaps, ...gone, ...lines].map((line) => `${kind}: ${line}`)
  })
  return { files, missing: [...new Set(missing)] }
}

/**
 * The editors' files in an emitted bundle (`initialAssets`: the shell's), and the source of
 * editor-preload.json and of each kind's editor-opening/<kind>.json. `fail` is the plugin
 * context's `error`; `saves` gives each kind's save files among its offline ones (`saveParts`).
 */
export function editorPreload(
  bundle: OutputBundle,
  chunks: OutputChunk[],
  initialAssets: string[],
  fail: (message: string) => never,
  saves: (
    kept: Record<string, string[]>,
    opening: Record<string, string[]>,
  ) => Record<string, Set<string>> = () => ({}),
): {
  editorAssets: Record<string, string[]>
  firstOpenAssets: Record<string, string[]>
  source: string
  openingSources: Record<string, string>
} {
  const editorAssets: Record<string, string[]> = Object.fromEntries(
    Object.entries(editorSources).map(([kind, source]) => {
      const chunk = findSourceChunk(chunks, source)
      if (!chunk) fail(`Missing editor source in emitted graph: ${kind}`)
      if (!hasLazyProvenance(chunks, chunk.fileName))
        fail(`Editor ${kind} has no dynamic-import provenance.`)
      if (initialAssets.includes(chunk.fileName))
        fail(`Editor ${kind} entered the initial shell dependency graph.`)
      // Fonts remain demand-loaded, including CJK unicode-range subsets.
      return [
        kind,
        [...chunksFor(bundle, chunk.fileName)].filter((file) => /\.(?:js|css|wasm)$/.test(file)),
      ]
    }),
  )
  // What opening an editor downloads before its own import() calls: the budget
  // in quality.md is measured on this list, the prefetch list grows below.
  const firstOpenAssets: Record<string, string[]> = Object.fromEntries(
    Object.entries(editorAssets).map(([kind, files]) => [kind, [...files]]),
  )
  // Sheets imports its dialogs, panels, other languages' dictionaries, the
  // metafile converter and the gateway's CSV, blank-workbook and save code on
  // first use; a first offline use (a new sheet too) still needs them.
  const sheetsLazy =
    /\/apps\/sheets\/src\/|\/packages\/xlsx-gateway\/src\/|\/packages\/docx-engine\/src\/metafile\.ts$/
  // what opening Sheets waits for: the lazy parts below come on first use
  const sheetsOpening = [...editorAssets.sheets!]
  const pending = [...editorAssets.sheets!]
  while (pending.length) {
    const chunk = bundle[pending.pop()!]
    if (chunk?.type !== 'chunk') continue
    for (const lazy of chunk.dynamicImports) {
      const target = bundle[lazy]
      if (target?.type !== 'chunk') continue
      if (!Object.keys(target.modules).some((id) => sheetsLazy.test(id.replaceAll('\\', '/'))))
        continue
      for (const file of chunksFor(bundle, lazy))
        if (/\.(?:js|css)$/.test(file) && !editorAssets.sheets!.includes(file)) {
          editorAssets.sheets!.push(file)
          pending.push(file)
        }
    }
  }
  // The design island reaches its editor and template index through import(),
  // so the shell never parses them; a first offline open still needs both. Its entry
  // (artboard-island.ts) also holds the editor's capability loaders: of those the SVG
  // editor's and the image editor's load on use, as when the editor imported them
  // itself (docs/spec/architecture.md, Artboard capabilities), and so do a .pptx save's
  // last step, what cuts its pictures' camera data and the player of PowerPoint's own
  // animations, which a deck that has one loads. The page's PowerPoint code comes while idle
  // (`artboardLikely`, kind-build-rules.ts): the workers open and save.
  const island = findSourceChunk(chunks, editorSources.design!)
  const loadedOnUse =
    /\/apps\/svg\/src\/|\/packages\/image-editor\/src\/|\/packages\/pptx-artboard\/src\/(?:index|preset-player)\.ts$|\/artboard\/src\/export\/(?:glad-package|picture-metadata)\.ts$/
  const islandLazy = (island?.dynamicImports ?? []).filter((lazy) => {
    const target = bundle[lazy]
    return !(
      target?.type === 'chunk' &&
      loadedOnUse.test((target.facadeModuleId ?? '').replaceAll('\\', '/'))
    )
  })
  for (const lazy of islandLazy)
    for (const file of chunksFor(bundle, lazy))
      if (/\.(?:js|css)$/.test(file) && !editorAssets.design!.includes(file))
        editorAssets.design!.push(file)
  // Slides is the design island on a deck: a first offline open needs the same files.
  for (const file of editorAssets.design!)
    if (!editorAssets.slides!.includes(file)) editorAssets.slides!.push(file)
  // the lazy parts an opened editor fetches while idle (`likelyAfterOpen`, src/shell-registry.ts)
  const openingAssets: Record<string, string[]> = {
    ...Object.fromEntries(Object.entries(editorAssets).map(([kind, files]) => [kind, [...files]])),
    sheets: sheetsOpening,
  }
  // the lazy chunks reached from `start` that match `rules`, with their static imports
  const lazyParts = (rules: { module: RegExp }[], start: string[]) => {
    const parts: string[] = []
    const pending = [...start]
    const seen = new Set(start)
    while (pending.length) {
      const chunk = bundle[pending.pop()!]
      if (chunk?.type !== 'chunk') continue
      for (const lazy of chunk.dynamicImports) {
        const target = bundle[lazy]
        if (target?.type !== 'chunk' || seen.has(lazy)) continue
        const ids = Object.keys(target.modules).map((id) => id.replaceAll('\\', '/'))
        if (!rules.some(({ module }) => ids.some((id) => module.test(id)))) continue
        for (const file of chunksFor(bundle, lazy))
          if (/\.(?:js|css|wasm)$/.test(file) && !seen.has(file)) {
            seen.add(file)
            parts.push(file)
            pending.push(file)
          }
      }
    }
    return parts
  }
  const likelyAssets: Record<string, string[]> = {}
  const onUseAssets: Record<string, string[]> = {}
  // every kind with likely or on-use parts (an editor may have on-use parts alone, as SVG)
  for (const kind of new Set([...Object.keys(likelyAfterOpen), ...Object.keys(onUseAfterOpen)])) {
    const opening = openingAssets[kind]
    // an editor switched off in this build (SVG, 3D) has no files and no parts
    if (!opening) continue
    const likely = lazyParts(likelyAfterOpen[kind] ?? [], opening)
    if (likelyAfterOpen[kind]) likelyAssets[kind] = likely
    // the on-use parts (`onUseAfterOpen`) also start from the likely ones
    const onUse = lazyParts(onUseAfterOpen[kind] ?? [], [...opening, ...likely])
    if (onUse.length) onUseAssets[kind] = onUse
    // the installed app's offline copy holds them too
    for (const file of [...likely, ...onUse])
      if (!editorAssets[kind]!.includes(file)) editorAssets[kind]!.push(file)
  }
  // Vite worker binaries are emitted assets and may not appear in the
  // parent chunk's importedAssets metadata. Include the known engine binary
  // explicitly so precompile remains after-paint and off the main thread.
  for (const file of Object.keys(bundle)) {
    if (file.startsWith('assets/sheets-list-')) editorAssets.sheets!.push(file)
    if (/gladoffice_xlsx_wasm_bg[^/]*\.wasm$/.test(file)) {
      editorAssets.sheets!.push(file)
      firstOpenAssets.sheets!.push(file)
      sheetsOpening.push(file)
    }
  }
  // Worker scripts are emitted assets too, reached only through
  // new URL('<name>.js', import.meta.url) in chunk code. Without them a
  // prefetched editor still cannot start its engine for a first offline open.
  const workerScripts = Object.values(bundle)
    .filter((entry) => entry.type === 'asset' && /\.m?js$/.test(entry.fileName))
    .map((entry) => entry.fileName)
  for (const files of [
    ...Object.values(editorAssets),
    ...Object.values(firstOpenAssets),
    ...Object.values(likelyAssets),
    ...Object.values(onUseAssets),
    ...Object.values(openingAssets),
  ]) {
    for (const file of [...files]) {
      const entry = bundle[file]
      if (entry?.type !== 'chunk') continue
      for (const worker of workerScripts)
        if (!files.includes(worker) && entry.code.includes(`"${worker.split('/').pop()}"`))
          files.push(...workerScriptFiles(worker).filter((file) => !files.includes(file)))
    }
  }
  // A worker the opening and a later part both name (Music's renderer, for playback and Export ›
  // Stems) is the opening's.
  for (const later of [likelyAssets, onUseAssets])
    for (const [kind, files] of Object.entries(later))
      later[kind] = files.filter((file) => !openingAssets[kind]!.includes(file))
  // A worker its editor starts only on use (`workersOnUse`, src/shell-registry.ts) leaves the
  // opening for the on-use parts: the offline list keeps it.
  for (const [kind, rules] of Object.entries(workersOnUse)) {
    const onUse = (file: string) => rules.some(({ worker }) => worker.test(file))
    for (const files of [openingAssets[kind]!, firstOpenAssets[kind]!])
      for (const file of files.filter(onUse)) {
        files.splice(files.indexOf(file), 1)
        const parts = (onUseAssets[kind] ??= [])
        if (!likelyAssets[kind]?.includes(file) && !parts.includes(file)) parts.push(file)
      }
  }
  // A worker's own lazy parts (`workerPartsOnUse`, src/shell-registry.ts): of the workers in an
  // editor's offline list, the parts holding a matching module, with their imports, join its
  // offline list and its on-use parts (the worker build's graph, config/capture-worker-graph.ts).
  // A part's WebAssembly (the AVIF and MP3 encoders') is an emitted asset its code names, in no graph.
  const wasmAssets = Object.keys(bundle).filter((file) => file.endsWith('.wasm'))
  for (const [kind, rules] of Object.entries(workerPartsOnUse)) {
    const files = editorAssets[kind]
    if (!files) continue
    const matches = (file: string) =>
      (workerModuleGraph[`worker:${file}`] ?? []).some((id) =>
        rules.some(({ module }) => module.test(`/${id.replaceAll('\\', '/')}`)),
      )
    const keep = (file: string) => {
      if (files.includes(file)) return
      files.push(file)
      const parts = (onUseAssets[kind] ??= [])
      if (!parts.includes(file)) parts.push(file)
      for (const imported of workerImportGraph[`worker:${file}`] ?? []) keep(imported)
      const entry = bundle[file]
      const code =
        entry?.type !== 'asset'
          ? ''
          : typeof entry.source === 'string'
            ? entry.source
            : new TextDecoder().decode(entry.source)
      const named = wasmAssets.filter((wasm) => code.includes(wasm.split('/').pop()!))
      // a part that loads WebAssembly under a name we did not find would fail offline silently
      if (/\.wasm\b/.test(code) && !named.length)
        throw new Error(`editor-preload: ${file} loads WebAssembly the offline list cannot find`)
      for (const wasm of named) keep(wasm)
    }
    for (const worker of files.filter((file) => workerScripts.includes(file)))
      for (const lazy of workerImportGraph[`worker:${worker}`] ?? []) if (matches(lazy)) keep(lazy)
  }
  // A worker's own lazy chunks are emitted assets as well, named only in the worker's code.
  // Sheets' engine worker loads its CSV import, save plan and repair on first use, which
  // were page chunks the prefetch list held, so a first offline use still finds them.
  // Only Sheets keeps them all: other editors keep only the parts their `workerPartsOnUse`
  // names (above; music's instruments alone are 75 files), and every entry makes
  // editor-preload.json larger.
  const workerCode = (file: string) => {
    const entry = bundle[file]
    if (entry?.type !== 'asset' || !workerScripts.includes(file)) return ''
    return typeof entry.source === 'string' ? entry.source : new TextDecoder().decode(entry.source)
  }
  for (const files of [editorAssets.sheets!])
    for (let index = 0; index < files.length; index++) {
      const code = workerCode(files[index]!)
      if (!code) continue
      for (const worker of workerScripts)
        if (!files.includes(worker) && code.includes(`"./${worker.split('/').pop()}"`))
          files.push(worker)
    }
  // What a Save and a recovery copy run (`saveCode`) comes first of the likely parts, whichever
  // rule keeps it: a part missing when the connection is lost refuses them. On a metered
  // connection they wait for the first edit (`save`).
  const saveAssets: Record<string, string[]> = {}
  for (const [kind, parts] of Object.entries(saves(editorAssets, openingAssets))) {
    const files = [...parts].flatMap((part) =>
      part.startsWith('worker:') ? workerScriptFiles(part.slice(7)) : [...chunksFor(bundle, part)],
    )
    const code = files.map(workerCode).join()
    files.push(...wasmAssets.filter((wasm) => code.includes(wasm.split('/').pop()!)))
    const gone = files.filter(
      (file) => /\.(?:js|wasm)$/.test(file) && !editorAssets[kind]!.includes(file),
    )
    if (gone.length)
      fail(`A save of ${kind} runs files its offline copy leaves out: ${gone.join(', ')}`)
    const late = [...new Set(files)].filter(
      (file) => editorAssets[kind]!.includes(file) && !openingAssets[kind]!.includes(file),
    )
    if (late.length) likelyAssets[kind] = [...new Set([...late, ...(likelyAssets[kind] ?? [])])]
    saveAssets[kind] = late
    if (onUseAssets[kind])
      onUseAssets[kind] = onUseAssets[kind].filter((file) => !late.includes(file))
  }
  // in KiB, rounded up: every first open downloads its kind's sizes (quality.md, Budgets,
  // First-open time), and byte counts made them about 0.8 KiB longer in Brotli
  const sizes: Record<string, number> = Object.fromEntries(
    [...new Set(Object.values(openingAssets).flat())].map((file) => {
      const entry = bundle[file]!
      const content = entry.type === 'chunk' ? entry.code : entry.source
      const bytes = typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength
      return [file, Math.ceil(bytes / 1024)]
    }),
  )
  return {
    editorAssets,
    firstOpenAssets,
    source: JSON.stringify({
      license: 'SPDX-License-Identifier: Apache-2.0',
      editors: editorAssets,
      // the files an editor's opening waits for and each one's size, as each kind's
      // editor-opening/<kind>.json has them (docs/spec/shell.md, Opening)
      opening: openingAssets,
      // what an opened editor fetches while idle (docs/spec/shell.md, No editor
      // before the first open)
      likely: likelyAssets,
      // what an open editor loads on first use, fetched first by the idle preload
      onUse: onUseAssets,
      save: saveAssets,
      sizes,
    }),
    // What an opening reads before its download: its own files and their sizes alone. The
    // whole list above is about 11 KB in Brotli, some 50 ms of every first open on the
    // reference profile (docs/spec/shell.md, Opening; quality.md, First-open time).
    openingSources: Object.fromEntries(
      Object.entries(openingAssets).map(([kind, files]) => [
        kind,
        JSON.stringify({
          license: 'SPDX-License-Identifier: Apache-2.0',
          files,
          sizes: Object.fromEntries(files.map((file) => [file, sizes[file]])),
        }),
      ]),
    ),
  }
}
