// SPDX-License-Identifier: Apache-2.0
// editor-preload.json from an in-memory chunk graph (config/editor-preload.ts): an editor whose
// feature switch is off is in no list, even when the registry names on-use parts for it.
import { readFileSync } from 'node:fs'
import type { EmittedAsset, OutputAsset, OutputBundle, OutputChunk } from 'rollup'
import { afterEach, expect, it, vi } from 'vitest'
import { kindRegistry, type KindBuild, type KindEntry } from '../src/shell-registry'
import { openCode, saveCode, savedFormats } from '../src/save-code'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

/** one chunk per editor entry, each a dynamic entry of its own */
function bundleFor(sources: Record<string, string>): {
  bundle: OutputBundle
  chunks: OutputChunk[]
} {
  const chunks = Object.entries(sources).map(
    ([kind, source]) =>
      ({
        type: 'chunk',
        fileName: `assets/${kind}.js`,
        facadeModuleId: `/repo${source}`,
        modules: {},
        imports: [],
        dynamicImports: [],
        isDynamicEntry: true,
        code: '',
      }) as unknown as OutputChunk,
  )
  return { bundle: Object.fromEntries(chunks.map((chunk) => [chunk.fileName, chunk])), chunks }
}

it('a build with the SVG editor off writes the preload lists without it', async () => {
  vi.stubEnv('GLADOFFICE_FEATURE_SVG', 'off')
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { editorPreload } = await import('../config/editor-preload')
  expect(editorSources.svg).toBeUndefined()
  const { bundle, chunks } = bundleFor(editorSources)
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  expect(preload.editorAssets.svg).toBeUndefined()
  expect(preload.source).not.toContain('"svg"')
  expect(preload.openingSources.svg).toBeUndefined()
})

it("each kind's opening list holds its own opening files and their sizes alone", async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  expect(JSON.parse(preload.openingSources.code!)).toEqual({
    license: 'SPDX-License-Identifier: Apache-2.0',
    files: ['assets/code.js'],
    sizes: { 'assets/code.js': 0 },
  })
})

// Sheets' mount asks the converter which formats it writes (bridge.ts, writableFormats)
it("Sheets' lists hold the office converter's client, its opening does not", async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const client = 'assets/index-C.js'
  const chunk = {
    type: 'chunk',
    fileName: client,
    modules: { '/repo/packages/office-convert/src/index.ts': {} },
    imports: [],
    dynamicImports: [],
    code: '',
  } as unknown as OutputChunk
  bundle[client] = chunk
  chunks.push(chunk)
  ;(bundle['assets/sheets.js'] as OutputChunk).dynamicImports.push(client)
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  expect(lists.likely!.sheets).toContain(client)
  expect(lists.editors!.sheets).toContain(client)
  expect(lists.opening!.sheets).not.toContain(client)
})

async function offlinePictures(ui: string, count: number) {
  const { editorSources, repoRoot } = await import('../config/build-env')
  const { editorPreload } = await import('../config/editor-preload')
  const { listPictures } = await import('../config/permission-pictures')
  const { bundle, chunks } = bundleFor(editorSources)
  const id = `${repoRoot}/node_modules/@univerjs/${ui}/lib/es/index.js`
  const original = readFileSync(id, 'utf8')
  const files: string[] = []
  const emitFile = ({ name, source }: EmittedAsset) => {
    const ref = String(files.length)
    const fileName = `assets/${name!.replace('.', `-${ref}.`)}`
    bundle[fileName] = { type: 'asset', fileName, source } as OutputAsset
    files.push(fileName)
    return ref
  }
  const code = (await listPictures.transform.call({ emitFile } as never, original, id))!
  expect(files).toHaveLength(count)
  const preload = editorPreload(bundle, chunks, [], expect.fail)
  for (const file of files) {
    expect(preload.firstOpenAssets.sheets).not.toContain(file)
    expect(preload.editorAssets.sheets).toContain(file)
    const picture = (bundle[file] as OutputAsset).source as Buffer
    expect(picture.toString('latin1', 8, 12)).toBe('WEBP')
  }
  return code.match(/import\.meta\.ROLLUP_FILE_URL_/g)
}

it("empty permission lists load their pictures from Sheets' offline files", async () => {
  expect(await offlinePictures('sheets-ui', 2)).toHaveLength(3)
})

it("list pickers load their previews from Sheets' offline files", async () => {
  expect(await offlinePictures('docs-ui', 12)).toHaveLength(12)
})

// docs/spec/shell.md, Idle preload of the main editors
it('the build fails on a preload rule or alternative that matches no module', async () => {
  vi.resetModules()
  const { deadPreloadRules } = await import('../config/editor-preload')
  const builds = {
    docs: {
      likelyAfterOpen: [{ module: /\/apps\/docs\/src\/(?:a|b)\.ts$/, why: 'both found' }],
      onUseAfterOpen: [
        { module: /\/apps\/docs\/src\/a\.ts$|\/apps\/docs\/src\/gone\.ts$/, why: 'one gone' },
        { module: /\/apps\/svg\/src\/x\.ts$|\/apps\/docs\/src\/b\.ts$/, why: 'svg is off' },
      ],
      workerPartsOnUse: [{ module: /\/packages\/w\/src\/[|]\.ts$/, why: 'no such worker part' }],
    },
    model: { onUseAfterOpen: [{ module: /\/apps\/model\//, why: 'kind is off' }] },
  }
  const ids = ['/repo/apps/docs/src/a.ts', '/repo/apps/docs/src/b.ts', '/packages/w/src/x.ts']
  expect(deadPreloadRules(ids, ['docs'], builds)).toEqual([
    'docs onUseAfterOpen rule "one gone": \\/apps\\/docs\\/src\\/gone\\.ts$ matches no module',
    'docs workerPartsOnUse rule "no such worker part": \\/packages\\/w\\/src\\/[|]\\.ts$ matches no module',
  ])
})

// docs/spec/shell.md, Idle preload of the main editors
it("the build fails on a part of a kind's save that its offline copy leaves out", async () => {
  vi.resetModules()
  const { saveParts } = await import('../config/editor-preload')
  const saves = {
    docs: {
      formats: ['docx'],
      starts: ['src/save.ts', 'src/save-job.ts'],
      leaves: { 'src/print.ts': 'printing' } as Record<string, string>,
    },
  }
  const imports = {
    'src/save.ts': { lazy: ['src/info.ts', 'src/print.ts', 'src/inlined.ts'], still: [] },
    'src/save-job.ts': { lazy: ['src/repair.ts'], still: [] },
    'src/ribbon.ts': { lazy: ['src/dialog.ts'], still: [] },
  }
  const modules = {
    'save.js': ['src/save.ts', 'src/save-job.ts'],
    'info.js': ['src/info.ts'],
    'repair.js': ['src/repair.ts'],
    'print.js': ['src/print.ts'],
    'dialog.js': ['src/dialog.ts'],
    'worker:job.js': ['src/save-job.ts'],
    'worker:job-repair.js': ['src/repair.ts'],
    'worker:other-info.js': ['src/info.ts'],
  }
  const workerImports = { 'worker:job.js': ['job-repair.js'] }
  let formats = ['docx']
  const found = (docs: string[]) => {
    const kept = { docs, model: [] }
    const kinds = ['docs', 'model']
    return saveParts(imports, modules, workerImports, kept, {}, kinds, saves, () => formats)
  }
  const missing = (docs: string[]) => found(docs).missing
  // neither a worker's copy for the page nor the page's for a worker
  expect(missing(['save.js', 'job.js', 'other-info.js', 'repair.js'])).toEqual([
    'docs: src/save.ts loads src/info.ts (info.js)',
    'docs: src/save-job.ts loads src/repair.ts (worker:job-repair.js)',
  ])
  expect(missing(['save.js', 'job.js', 'info.js', 'job-repair.js'])).toEqual([])
  expect(missing([])).toEqual([
    'docs: src/save.ts is not kept',
    'docs: src/save-job.ts is not kept',
  ])
  // the files the save is in and loads, the worker's own copy of what the worker runs
  expect(found(['save.js', 'job.js', 'info.js', 'job-repair.js', 'print.js']).files).toEqual({
    docs: new Set(['save.js', 'info.js', 'worker:job.js', 'worker:job-repair.js']),
    model: new Set(),
  })
  // a start that was renamed or removed, and an exception for a part that is no more
  saves.docs.starts.push('src/recovery.ts')
  saves.docs.leaves['src/preview.ts'] = 'the preview'
  expect(missing(['save.js', 'job.js', 'info.js', 'job-repair.js'])).toEqual([
    'docs: src/recovery.ts is no module of the build',
    'docs: src/preview.ts is no module of the build',
  ])
  // a format the kind now writes that no entry names, and an entry for one it writes no more
  formats = ['epub']
  expect(missing(['save.js', 'job.js', 'info.js', 'job-repair.js']).slice(0, 2)).toEqual([
    'docs: epub has no start (apps/web/src/save-code.ts)',
    'docs: docx is not written (apps/web/src/save-code.ts)',
  ])
})

// docs/spec/shell.md, Idle preload of the main editors
it("every format a kind saves in, from the app's own lists, has a start or a reason", () => {
  expect(Object.keys(saveCode).sort()).toEqual(
    Object.keys(kindRegistry)
      .filter((kind) => !(kindRegistry as Record<string, KindEntry>)[kind]!.viewer)
      .sort(),
  )
  // both halves of the list: what a kind writes back, and what Save As adds
  expect(savedFormats('docs')).toEqual(expect.arrayContaining(['docx', 'md', 'htm', 'odt', 'txt']))
  expect(savedFormats('image')).toEqual(expect.arrayContaining(['bmp', 'tga', 'recovery']))
  expect(savedFormats('docs')).not.toContain('pages')
  for (const [kind, { formats, idle, online, never }] of Object.entries(saveCode)) {
    expect(formats, kind).toEqual(expect.arrayContaining([...(idle?.formats ?? [])]))
    const named = [...formats, ...Object.keys({ ...online, ...never })]
    expect(named.sort(), kind).toEqual(savedFormats(kind).sort())
  }
})

it('the build fails on a part of what opens a file that the offline copy leaves out', async () => {
  const { saveParts } = await import('../config/editor-preload')
  const worker = 'packages/markdown-docx/src/markup-worker.ts'
  const part = 'packages/markdown-docx/src/editor.ts'
  const modules = { 'worker:assets/markup-W.js': [worker], 'worker:assets/editor-E.js': [part] }
  const imports = { [worker]: { still: [], lazy: [part] } }
  const graph = { 'worker:assets/markup-W.js': ['assets/editor-E.js'] }
  const docs = { ...openCode.docs!, starts: [worker], leaves: {} }
  const missing = (kept: string[]) =>
    saveParts(imports, modules, graph, { docs: kept }, {}, ['docs'], { docs }, () => []).missing
  expect(missing(['assets/markup-W.js']).join()).toContain(`docs: ${worker} loads ${part}`)
  expect(missing(['assets/markup-W.js', 'assets/editor-E.js'])).toEqual([])
})

it.each(Object.entries(saveCode))(
  'a new part, a new part of a part and a new package in the save of %s fail the build',
  async (kind, { starts, leaves, idle }) => {
    const { saveParts } = await import('../config/editor-preload')
    const folder = starts[0]!.replace(/[^/]+$/, '')
    const [part, deeper, ours] = [`${folder}new-part.ts`, `${folder}deeper.ts`, `${folder}ours.ts`]
    const own = [...starts, ...Object.keys({ ...leaves, ...idle?.modules }), ours]
    const modules = Object.fromEntries([
      ...own.map((id) => [`${id}.js`, [id]]),
      ...[part, deeper, 'node_modules/new/index.js'].map((id) => [`new/${id}.js`, [id]]),
    ])
    const kept = { [kind]: own.map((id) => `${id}.js`) }
    const found = (imports: Record<string, { lazy: string[]; still: string[] }>) =>
      saveParts(imports, modules, {}, kept, {}, [kind]).missing
    const lazy = (...parts: string[]) => ({ lazy: parts, still: [] })
    for (const start of starts) {
      expect(found({ [start]: lazy(ours, ...Object.keys(leaves ?? {})) })).toEqual([])
      expect(found({ [start]: lazy(part) }).join()).toContain(`${start} loads ${part}`)
      expect(found({ [start]: lazy(ours), [ours]: lazy(deeper) }).join()).toContain(
        `${ours} loads ${deeper}`,
      )
      expect(found({ [start]: lazy('node_modules/new/index.js') }).join()).toContain(
        `${start} loads node_modules/new/index.js`,
      )
    }
  },
)

it('the first Sheets edit keeps the save schema offline', async () => {
  const { saveParts } = await import('../config/editor-preload')
  const check = 'apps/sheets/src/web/save-refused.ts'
  const schema = 'apps/sheets/src/shared/desktop-api/save-schema.ts'
  const imports = { [check]: { still: [], lazy: [schema] } }
  const modules = { 'open.js': [check], 'schema.js': [schema] }
  const kept = { sheets: Object.keys(modules) }
  const opening = { sheets: ['open.js'] }
  expect(saveParts(imports, modules, {}, kept, opening, ['sheets']).files.sheets).toContain(
    'schema.js',
  )
})

it('the build also fails on a part that only a part of the save loads', async () => {
  vi.resetModules()
  const { saveParts } = await import('../config/editor-preload')
  const saves = {
    pdf: {
      formats: ['pdf'],
      starts: ['src/save.ts', 'src/save.worker.ts'],
      leaves: { 'src/picker.ts': 'the picker' },
      idle: { formats: [], modules: {} as Record<string, string> },
    },
  }
  const imports = {
    // of the opening: it loads parts for other things
    'src/toolbar.ts': { lazy: ['src/dialog.ts'], still: [] },
    'src/save.ts': { lazy: ['src/text.ts'], still: ['src/toolbar.ts', 'src/zip.ts'] },
    'src/zip.ts': { lazy: ['src/deflate.ts'], still: [] },
    'src/text.ts': { lazy: [], still: ['src/fonts.ts', 'src/toolbar.ts'] },
    'src/fonts.ts': { lazy: ['src/shaping.ts', 'src/picker.ts'], still: ['src/barrel.ts'] },
    // a worker has only its work
    'src/save.worker.ts': { lazy: [], still: ['src/engine.ts'] },
    'src/engine.ts': { lazy: ['src/tables.ts'], still: [] },
    'src/tables.ts': { lazy: ['src/hash.ts'], still: [] },
    // not in the build: nothing uses it
    'src/barrel.ts': { lazy: ['src/dialog.ts'], still: ['src/fonts.ts'] },
  }
  const modules = {
    'editor.js': ['src/toolbar.ts'],
    'saving.js': ['src/save.ts', 'src/zip.ts'],
    'deflate.js': ['src/deflate.ts'],
    'text.js': ['src/text.ts', 'src/fonts.ts'],
    'shaping.js': ['src/shaping.ts'],
    'picker.js': ['src/picker.ts'],
    'dialog.js': ['src/dialog.ts'],
    'worker:save.js': ['src/save.worker.ts', 'src/engine.ts'],
    'worker:tables.js': ['src/tables.ts'],
    'worker:hash.js': ['src/hash.ts'],
  }
  const workerImports = { 'worker:save.js': ['tables.js'], 'worker:tables.js': ['hash.js'] }
  const found = (pdf: string[]) => {
    const opening = { pdf: ['editor.js'] }
    const formats = () => ['pdf']
    return saveParts(imports, modules, workerImports, { pdf }, opening, ['pdf'], saves, formats)
  }
  const kept = ['editor.js', 'saving.js', 'text.js', 'save.js', 'tables.js']
  expect(found(kept).missing).toEqual([
    'pdf: src/zip.ts loads src/deflate.ts (deflate.js)',
    'pdf: src/fonts.ts loads src/shaping.ts (shaping.js)',
    'pdf: src/tables.ts loads src/hash.ts (worker:hash.js)',
  ])
  const whole = found([...kept, 'deflate.js', 'shaping.js', 'hash.js'])
  expect(whole.missing).toEqual([])
  expect([...whole.files.pdf!]).toEqual(expect.arrayContaining(['shaping.js', 'worker:hash.js']))
  // a part only some formats need is asked for too, but a metered line's first edit leaves it
  saves.pdf.idle.modules['src/shaping.ts'] = 'a format'
  expect(found(kept).missing).toContain('pdf: src/fonts.ts loads src/shaping.ts (shaping.js)')
  const some = found([...kept, 'deflate.js', 'shaping.js', 'hash.js'])
  expect(some.missing).toEqual([])
  expect([...whole.files.pdf!].filter((file) => !some.files.pdf!.has(file))).toEqual(['shaping.js'])
})

it('what a save runs is fetched while idle, before the other likely parts', async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { workerImportGraph, workerModuleGraph, workerStaticImports } =
    await import('../config/capture-worker-graph')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const lazy = (fileName: string, module: string, code = '') => {
    const modules = { [`/repo/${module}`]: {} }
    const chunk = { type: 'chunk', fileName, modules, imports: [], dynamicImports: [], code }
    bundle[fileName] = chunk as unknown as OutputChunk
    chunks.push(bundle[fileName] as OutputChunk)
    ;(bundle['assets/docs.js'] as OutputChunk).dynamicImports.push(fileName)
  }
  const asset = (fileName: string, source = '') =>
    (bundle[fileName] = { type: 'asset', fileName, source } as unknown as OutputBundle[string])
  lazy('assets/fonts-F.js', 'apps/docs/src/renderer/font-embed-save.ts')
  lazy('assets/menu-M.js', 'apps/docs/src/web-svelte/ContextMenu.svelte')
  ;(bundle['assets/docs.js'] as OutputChunk).code =
    'new URL("docx-build.worker-D.js",import.meta.url)'
  asset('assets/docx-build.worker-D.js')
  asset('assets/repair-R.js', 'new URL("repair-W.wasm",import.meta.url)')
  asset('assets/repair-W.wasm')
  asset('assets/chart-C.js')
  const parts = ['assets/repair-R.js', 'assets/chart-C.js']
  Object.assign(workerImportGraph, {
    'worker:assets/docx-build.worker-D.js': parts,
    'worker:assets/repair-R.js': [],
    'worker:assets/chart-C.js': [],
  })
  Object.assign(workerModuleGraph, {
    'worker:assets/repair-R.js': ['packages/ooxml-repair/src/index.ts'],
    'worker:assets/chart-C.js': ['packages/docs-core/src/chart-part-patches.ts'],
  })
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const saved = ['assets/fonts-F.js', 'worker:assets/repair-R.js', 'assets/docs.js']
  const { source } = editorPreload(bundle, chunks, [], fail, () => ({ docs: new Set(saved) }))
  const lists = JSON.parse(source) as Record<string, Record<string, string[]>>
  const save = ['assets/fonts-F.js', 'assets/repair-R.js', 'assets/repair-W.wasm']
  expect(lists.likely!.docs!.slice(0, 3)).toEqual(save)
  // a metered connection fetches these alone, with the first edit
  expect(lists.save!.docs).toEqual(save)
  expect(lists.likely!.docs).toContain('assets/menu-M.js')
  // the opening's own files stay there, the parts no save runs stay on use
  expect(lists.likely!.docs).not.toContain('assets/docs.js')
  expect(lists.onUse!.docs).toContain('assets/chart-C.js')
  for (const file of save) expect(lists.onUse!.docs, file).not.toContain(file)
  // a file one of them imports and no rule keeps fails the build
  workerStaticImports['worker:assets/repair-R.js'] = ['assets/zip-Z.js']
  asset('assets/zip-Z.js')
  expect(() => editorPreload(bundle, chunks, [], fail, () => ({ docs: new Set(saved) }))).toThrow(
    'A save of docs runs files its offline copy leaves out: assets/zip-Z.js',
  )
  delete workerStaticImports['worker:assets/repair-R.js']
})

it.each(['slides', 'design', 'sheets'])(
  "a first offline save of %s finds the page's last steps, the document properties and the macros left out",
  async (kind) => {
    const { kindBuild } = await import('../src/shell-registry')
    const rules = (kindBuild as Record<string, KindBuild>)[kind]!.onUseAfterOpen!
    for (const name of ['doc-info-write', 'index']) {
      const step = `/repo/packages/ooxml-repair/src/${name}.ts`
      expect(rules.some(({ module }) => module.test(step))).toBe(true)
    }
  },
)

// docs/spec/shell.md, Idle preload of the main editors (a worker's own lazy parts)
it("a Music import finds the import Worker and its ZIP checks offline, not the synthesizer's instruments", async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { workerImportGraph, workerModuleGraph } = await import('../config/capture-worker-graph')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const asset = (fileName: string, source: string) =>
    (bundle[fileName] = { type: 'asset', fileName, source } as unknown as OutputBundle[string])
  // Music's opening names its render Worker and imports the score importer on use
  const music = bundle['assets/music.js'] as OutputChunk
  music.code = 'new URL("render-worker-R.js",import.meta.url)'
  music.dynamicImports = ['assets/import-score-I.js']
  const importer = {
    type: 'chunk',
    fileName: 'assets/import-score-I.js',
    modules: { '/repo/apps/music/src/import-score.ts': {} },
    imports: [],
    dynamicImports: [],
    // Stems names the opening's own render Worker too: it stays the opening's
    code: 'new URL("import-worker-W.js",import.meta.url);new URL("render-worker-R.js",import.meta.url)',
  } as unknown as OutputChunk
  bundle[importer.fileName] = importer
  chunks.push(importer)
  // the import Worker loads the ZIP checks with the first .mxl; both Workers name an instrument
  asset('assets/render-worker-R.js', 'import("./piano-P.js")')
  asset('assets/import-worker-W.js', 'import("./index-Z.js");import("./zip-parts-Q.js")')
  asset('assets/index-Z.js', '')
  asset('assets/zip-parts-Q.js', '')
  asset('assets/piano-P.js', '')
  Object.assign(workerImportGraph, {
    'worker:assets/render-worker-R.js': ['assets/piano-P.js'],
    'worker:assets/import-worker-W.js': ['assets/index-Z.js', 'assets/zip-parts-Q.js'],
    'worker:assets/index-Z.js': [],
    'worker:assets/zip-parts-Q.js': [],
    'worker:assets/piano-P.js': [],
  })
  Object.assign(workerModuleGraph, {
    'worker:assets/index-Z.js': [
      'packages/zip-gate/src/byte-stream.ts',
      'packages/zip-gate/src/glad/central-directory.ts',
      'packages/zip-gate/src/index.ts',
    ],
    'worker:assets/zip-parts-Q.js': ['packages/platform/src/zip-parts.ts'],
    'worker:assets/piano-P.js': ['packages/music-core/src/synth/instruments/piano.ts'],
  })
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  const offline = preload.editorAssets.music!
  for (const file of [
    'assets/import-score-I.js',
    'assets/import-worker-W.js',
    'assets/index-Z.js',
    'assets/zip-parts-Q.js',
  ]) {
    expect(offline, file).toContain(file)
    expect(lists.onUse!.music, file).toContain(file)
    expect(lists.opening!.music, file).not.toContain(file)
  }
  expect(lists.opening!.music).toContain('assets/render-worker-R.js')
  expect(lists.onUse!.music).not.toContain('assets/render-worker-R.js')
  expect(offline).not.toContain('assets/piano-P.js')
  expect(preload.firstOpenAssets.music).not.toContain('assets/index-Z.js')
})

it("a Music audio export finds the encode Worker's FLAC and MP3 encoders offline", async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { workerImportGraph, workerModuleGraph } = await import('../config/capture-worker-graph')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const asset = (fileName: string, source: string) =>
    (bundle[fileName] = { type: 'asset', fileName, source } as unknown as OutputBundle[string])
  const music = bundle['assets/music.js'] as OutputChunk
  music.dynamicImports = ['assets/audio-encode-E.js']
  const encode = {
    type: 'chunk',
    fileName: 'assets/audio-encode-E.js',
    modules: { '/repo/apps/music/src/audio-encode.ts': {} },
    imports: [],
    dynamicImports: [],
    code: 'new URL("audio-worker-A.js",import.meta.url)',
  } as unknown as OutputChunk
  bundle[encode.fileName] = encode
  chunks.push(encode)
  // the Worker loads each encoder with the first export of its format
  asset('assets/audio-worker-A.js', 'import("./flac-F.js");import("./encode-N.js")')
  asset('assets/flac-F.js', '')
  asset('assets/encode-N.js', 'import("./mp3-M.js")')
  asset('assets/mp3-M.js', '')
  Object.assign(workerImportGraph, {
    'worker:assets/audio-worker-A.js': ['assets/flac-F.js', 'assets/encode-N.js'],
    'worker:assets/flac-F.js': [],
    'worker:assets/encode-N.js': ['assets/mp3-M.js'],
    'worker:assets/mp3-M.js': [],
  })
  Object.assign(workerModuleGraph, {
    'worker:assets/flac-F.js': ['packages/music-core/src/flac.ts'],
    'worker:assets/encode-N.js': ['packages/audio-core/src/encoders/encode.ts'],
    'worker:assets/mp3-M.js': ['packages/audio-core/src/encoders/mp3.ts'],
  })
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  for (const file of ['assets/audio-worker-A.js', 'assets/flac-F.js', 'assets/mp3-M.js']) {
    expect(preload.editorAssets.music, file).toContain(file)
    expect(lists.opening!.music, file).not.toContain(file)
  }
})

it.each(['slides', 'design'])(
  "%s fetches the page's PowerPoint code while idle, so a first export offline has it, and not to open",
  async (kind) => {
    vi.resetModules()
    const { editorSources } = await import('../config/build-env')
    const { editorPreload } = await import('../config/editor-preload')
    const { bundle, chunks } = bundleFor(editorSources)
    const lazy = (fileName: string, source: string, imports: string[] = []) => {
      const chunk = {
        type: 'chunk',
        fileName,
        facadeModuleId: `/repo${source}`,
        modules: { [`/repo${source}`]: {} },
        imports,
        dynamicImports: [],
        isDynamicEntry: true,
        code: '',
      } as unknown as OutputChunk
      bundle[fileName] = chunk
      chunks.push(chunk)
    }
    lazy('assets/pptx-open.js', '/packages/pptx-artboard/src/open.ts')
    lazy('assets/pptx-engine.js', '/packages/pptx-engine/src/glad/index.ts')
    lazy('assets/pptx.js', '/packages/pptx-artboard/src/index.ts', ['assets/pptx-engine.js'])
    // design and slides are one island
    for (const one of ['slides', 'design'])
      (bundle[`assets/${one}.js`] as OutputChunk).dynamicImports = [
        'assets/pptx-open.js',
        'assets/pptx.js',
      ]
    const preload = editorPreload(bundle, chunks, [], (message) => {
      throw new Error(message)
    })
    const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
    expect(lists.opening![kind]).toContain('assets/pptx-open.js')
    for (const file of ['assets/pptx.js', 'assets/pptx-engine.js']) {
      expect(lists.opening![kind], file).not.toContain(file)
      expect(lists.likely![kind], file).toContain(file)
      expect(preload.editorAssets[kind], file).toContain(file)
    }
  },
)

// the .docx build Worker's lazy parts: every Save's, then those only some documents need
const docxWorkerParts: [file: string, module: string][] = [
  ['assets/field-check-F.js', 'packages/docs-core/src/editor/convert/field-check.ts'],
  ['assets/repair-R.js', 'packages/ooxml-repair/src/index.ts'],
  ['assets/sha2-S.js', 'node_modules/@noble/hashes/sha2.js'],
  ['assets/chart-part-patches-C.js', 'packages/docs-core/src/chart-part-patches.ts'],
  ['assets/docx-data-binding-B.js', 'packages/docs-core/src/docx-data-binding.ts'],
  ['assets/docx-3d-M.js', 'packages/docs-core/src/model3d/docx.ts'],
]

it.each(docxWorkerParts)(
  "a Docs file saved for the first time offline finds the .docx build Worker's lazy part %s",
  async (file, module) => {
    vi.resetModules()
    const { editorSources } = await import('../config/build-env')
    const { workerImportGraph, workerModuleGraph } = await import('../config/capture-worker-graph')
    const { editorPreload } = await import('../config/editor-preload')
    const { bundle, chunks } = bundleFor(editorSources)
    const asset = (fileName: string) =>
      (bundle[fileName] = {
        type: 'asset',
        fileName,
        source: '',
      } as unknown as OutputBundle[string])
    const docs = bundle['assets/docs.js'] as OutputChunk
    docs.code = 'new URL("docx-build.worker-D.js",import.meta.url)'
    for (const name of ['assets/docx-build.worker-D.js', file, 'assets/utils-U.js']) asset(name)
    // the part's own static import, which goes with it (sha2's utils, in a real build)
    Object.assign(workerImportGraph, {
      'worker:assets/docx-build.worker-D.js': [file],
      [`worker:${file}`]: ['assets/utils-U.js'],
      'worker:assets/utils-U.js': [],
    })
    Object.assign(workerModuleGraph, {
      [`worker:${file}`]: [module],
      'worker:assets/utils-U.js': ['node_modules/@noble/hashes/utils.js'],
    })
    const fail = (message: string): never => {
      throw new Error(message)
    }
    const preload = editorPreload(bundle, chunks, [], fail)
    const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
    for (const kept of [file, 'assets/utils-U.js']) {
      expect(preload.editorAssets.docs, kept).toContain(kept)
      expect(lists.onUse!.docs, kept).toContain(kept)
      expect(lists.opening!.docs, kept).not.toContain(kept)
    }
  },
)

// docs/spec/architecture.md, A worker's entry chunk is never imported
it("a worker's modules chunk goes wherever its worker goes, its lazy parts too", async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { workerImportGraph, workerModuleGraph, workerStaticImports } =
    await import('../config/capture-worker-graph')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const asset = (fileName: string, source: string) =>
    (bundle[fileName] = { type: 'asset', fileName, source } as unknown as OutputBundle[string])
  // Sheets opens with its engine worker; Docs starts its .docx build worker on use
  ;(bundle['assets/sheets.js'] as OutputChunk).code =
    'new URL("engine.worker-E.js",import.meta.url)'
  ;(bundle['assets/docs.js'] as OutputChunk).code =
    'new URL("docx-build.worker-D.js",import.meta.url)'
  asset('assets/engine.worker-E.js', 'import"./engine.worker-modules-M.js"')
  asset('assets/engine.worker-modules-M.js', 'import("./save-plan-S.js")')
  asset('assets/save-plan-S.js', 'import"./engine.worker-modules-M.js"')
  asset('assets/docx-build.worker-D.js', 'import"./docx-build.worker-modules-N.js"')
  asset('assets/docx-build.worker-modules-N.js', 'import("./field-check-F.js")')
  asset('assets/field-check-F.js', '')
  Object.assign(workerStaticImports, {
    'worker:assets/engine.worker-E.js': ['assets/engine.worker-modules-M.js'],
    'worker:assets/save-plan-S.js': ['assets/engine.worker-modules-M.js'],
    'worker:assets/docx-build.worker-D.js': ['assets/docx-build.worker-modules-N.js'],
  })
  Object.assign(workerImportGraph, {
    'worker:assets/engine.worker-E.js': ['assets/engine.worker-modules-M.js'],
    'worker:assets/engine.worker-modules-M.js': ['assets/save-plan-S.js'],
    'worker:assets/docx-build.worker-D.js': ['assets/docx-build.worker-modules-N.js'],
    'worker:assets/docx-build.worker-modules-N.js': ['assets/field-check-F.js'],
    'worker:assets/field-check-F.js': [],
  })
  Object.assign(workerModuleGraph, {
    'worker:assets/field-check-F.js': ['packages/docs-core/src/editor/convert/field-check.ts'],
  })
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  for (const file of ['assets/engine.worker-E.js', 'assets/engine.worker-modules-M.js']) {
    expect(lists.opening!.sheets, file).toContain(file)
    expect(preload.firstOpenAssets.sheets, file).toContain(file)
  }
  expect(preload.editorAssets.sheets).toContain('assets/save-plan-S.js')
  for (const file of [
    'assets/docx-build.worker-D.js',
    'assets/docx-build.worker-modules-N.js',
    'assets/field-check-F.js',
  ]) {
    expect(preload.editorAssets.docs, file).toContain(file)
    expect(lists.onUse!.docs, file).toContain(file)
    expect(lists.opening!.docs, file).not.toContain(file)
  }
})

// docs/spec/quality.md, What Docs loads only on use
it('the worker that reads Markdown and HTML stays out of the opening of Docs, and offline', async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { workerImportGraph, workerModuleGraph, workerStaticImports } =
    await import('../config/capture-worker-graph')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const [entry, modules] = ['assets/markup-worker-W.js', 'assets/markup-worker-modules-M.js']
  // its lazy part, which reads the file (`docsWorkerParts`)
  const reader = 'assets/editor-R.js'
  ;(bundle['assets/docs.js'] as OutputChunk).code = 'new URL("markup-worker-W.js",import.meta.url)'
  for (const fileName of [entry, modules, reader])
    bundle[fileName] = { type: 'asset', fileName, source: '' } as unknown as OutputBundle[string]
  Object.assign(workerStaticImports, { [`worker:${entry}`]: [modules] })
  Object.assign(workerImportGraph, {
    [`worker:${entry}`]: [modules],
    [`worker:${modules}`]: [reader],
  })
  Object.assign(workerModuleGraph, {
    [`worker:${reader}`]: ['packages/markdown-docx/src/editor.ts'],
  })
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  for (const file of [entry, modules, reader]) {
    expect(preload.editorAssets.docs, file).toContain(file)
    expect(lists.onUse!.docs, file).toContain(file)
    expect(lists.opening!.docs, file).not.toContain(file)
  }
})

// docs/spec/shell.md, The first edit of a document: it and the installed app fetch `editors`
it('Docs, Slides and Design keep the embedded-font code of their saves, outside the opening', async () => {
  const { editorSources } = await import('../config/build-env')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const lazy = (name: string, module: string, dynamicImports: string[] = []) => {
    const fileName = `assets/${name}.js`
    const modules = { [`/repo/${module}`]: {} }
    const chunk = { type: 'chunk', fileName, modules, imports: [], dynamicImports, code: '' }
    bundle[fileName] = chunk as unknown as OutputChunk
    chunks.push(bundle[fileName] as OutputChunk)
    return fileName
  }
  const code = lazy('embed-E', 'packages/fonts/src/embed/index.ts')
  const docs = lazy('font-embed-save-D', 'apps/docs/src/renderer/font-embed-save.ts', [code])
  const pptx = lazy('embed-fonts-P', 'packages/artboard/src/pptx/embed-fonts.ts')
  const board = lazy('embedding-B', 'packages/artboard/src/fonts/embedding.ts', [code, pptx])
  const kept = {
    docs: [docs, code],
    slides: [board, pptx, code],
    design: [board, pptx, code],
  }
  ;(bundle['assets/docs.js'] as OutputChunk).dynamicImports.push(docs)
  // the design island's own import() is its opening: the editor, which loads these on use
  const editor = lazy('editor-A', 'packages/artboard/src/mount.ts', [board])
  for (const island of ['slides', 'design'])
    (bundle[`assets/${island}.js`] as OutputChunk).dynamicImports.push(editor)
  const preload = editorPreload(bundle, chunks, [], (message) => {
    throw new Error(message)
  })
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  for (const [kind, files] of Object.entries(kept))
    for (const file of files) {
      expect(lists.editors![kind], `${kind} ${file}`).toContain(file)
      expect(lists.opening![kind], `${kind} ${file}`).not.toContain(file)
    }
})

// docs/spec/shell.md, No editor before the first open
it("Slides and Design open without the player of PowerPoint's own animations, and keep it offline", async () => {
  const { editorSources } = await import('../config/build-env')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const part = (module: string) => {
    const fileName = `assets/${module.replaceAll(/\W/g, '-')}.js`
    const id = `/repo/packages/${module}.ts`
    bundle[fileName] = {
      type: 'chunk',
      fileName,
      facadeModuleId: id,
      modules: { [id]: {} },
      imports: [],
      dynamicImports: [],
      code: '',
    } as unknown as OutputChunk
    chunks.push(bundle[fileName] as OutputChunk)
    for (const island of ['slides', 'design'])
      (bundle[`assets/${island}.js`] as OutputChunk).dynamicImports.push(fileName)
    return fileName
  }
  const player = part('pptx-artboard/src/preset-player')
  const atOnce = ['artboard/src/mount', 'templates/src/index', 'pptx-artboard/src/open'].map(part)
  const { source } = editorPreload(bundle, chunks, [], (message) => {
    throw new Error(message)
  })
  const lists = JSON.parse(source) as Record<string, Record<string, string[]>>
  for (const kind of ['slides', 'design']) {
    expect(lists.opening![kind]).toEqual(expect.arrayContaining(atOnce))
    expect(lists.opening![kind]).not.toContain(player)
    expect(lists.onUse![kind]).toContain(player)
    expect(lists.editors![kind]).toContain(player)
  }
})

// docs/spec/editors/design-slide-tools.md, Record a talk, PowerPoint
it('an offline .pptx save of Slides finds what writes a recorded talk, which no first edit fetches', async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { editorPreload, saveParts } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const write = 'packages/artboard/src/export/pptx-write.ts'
  const narration = 'packages/artboard/src/talk/narration.ts'
  const encode = 'packages/audio-core/src/encoders/encode.ts'
  const encoders = ['encoders/m4a', 'encoders/mp3', 'flac', 'project-media'].map(
    (name) => `packages/audio-core/src/${name}.ts`,
  )
  const modules: Record<string, string[]> = {}
  const add = (name: string, ids: string[], imports: string[], dynamicImports: string[]) => {
    const fileName = `assets/${name}.js`
    const own = Object.fromEntries(ids.map((id) => [`/repo/${id}`, {}]))
    const chunk = { type: 'chunk', fileName, modules: own, imports, dynamicImports, code: '' }
    bundle[fileName] = chunk as unknown as OutputChunk
    chunks.push(bundle[fileName] as OutputChunk)
    modules[fileName] = ids
    return fileName
  }
  const lazy = encoders.map((id, at) => add(`encoder-${at}`, [id], [], []))
  const encoding = add('encode-E', [encode], [], lazy)
  const talk = add('narration-N', [narration], [encoding], [])
  const editor = add('editor-A', ['packages/artboard/src/mount.ts', write], [], [talk])
  for (const island of ['slides', 'design'])
    (bundle[`assets/${island}.js`] as OutputChunk).dynamicImports.push(editor)
  const imports = {
    [write]: { lazy: [narration], still: [] },
    [narration]: { lazy: [], still: [encode] },
    [encode]: { lazy: encoders, still: [] },
  }
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const { source } = editorPreload(
    bundle,
    chunks,
    [],
    fail,
    (kept, opening) => saveParts(imports, modules, {}, kept, opening).files,
  )
  const lists = JSON.parse(source) as Record<string, Record<string, string[]>>
  for (const file of [talk, encoding]) {
    expect(lists.onUse!.slides).toContain(file)
    for (const list of ['opening', 'likely', 'save'])
      expect(lists[list]!.slides, `${list} ${file}`).not.toContain(file)
  }
  for (const file of lazy) expect(lists.editors!.slides).not.toContain(file)
  // the other starts are in no chunk here
  const loads = (kept: string[]) =>
    saveParts(imports, modules, {}, { slides: kept }, lists.opening!, ['slides']).missing.filter(
      (line) => !line.endsWith('is no module of the build'),
    )
  expect(loads(lists.editors!.slides!)).toEqual([])
  expect(loads(lists.editors!.slides!.filter((file) => file !== talk))).toEqual([
    `slides: ${write} loads ${narration} (${talk})`,
  ])
})

// docs/spec/audio.md, Budgets
it("an Audio opened once online keeps Save's write guard, the label strip and the encode Worker's own parts offline", async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { workerImportGraph, workerModuleGraph } = await import('../config/capture-worker-graph')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const asset = (fileName: string, source: string) =>
    (bundle[fileName] = { type: 'asset', fileName, source } as unknown as OutputBundle[string])
  const lazy = (fileName: string, module: string) => {
    const chunk = {
      type: 'chunk',
      fileName,
      modules: { [`/repo/${module}`]: {} },
      imports: [],
      dynamicImports: [],
      code: '',
    } as unknown as OutputChunk
    bundle[fileName] = chunk
    chunks.push(chunk)
  }
  const audio = bundle['assets/audio.js'] as OutputChunk
  audio.code = 'new URL("worker-E.js",import.meta.url)'
  audio.dynamicImports = [
    'assets/write-guard-G.js',
    'assets/LabelStrip-L.js',
    'assets/ask-bitrate-B.js',
  ]
  lazy('assets/write-guard-G.js', 'packages/platform/src/write-guard.ts')
  lazy('assets/LabelStrip-L.js', 'apps/audio/src/LabelStrip.svelte')
  // the bitrate an MP3's Save As asks before the Worker encodes it
  lazy('assets/ask-bitrate-B.js', 'apps/audio/src/ask-bitrate.ts')
  // the page's other parts on first use: Save As Ogg Opus, Export label ranges, the command
  // search, the sound effects picker with the sounds it renders
  const onUse = {
    'assets/opus-O.js': 'packages/audio-core/src/encoders/opus.ts',
    'assets/opus-config-C.js': 'packages/audio-core/src/encoders/opus-config.ts',
    'assets/encode-N.js': 'packages/audio-core/src/encoders/encode.ts',
    'assets/label-export-X.js': 'apps/audio/src/label-export.ts',
    'assets/command-search-S.js': 'apps/audio/src/command-search.ts',
    'assets/SoundPicker-P.js': 'apps/audio/src/SoundPicker.svelte',
    'assets/index-F.js': 'packages/music-core/src/sfx/index.ts',
  }
  for (const [file, module] of Object.entries(onUse)) {
    audio.dynamicImports.push(file)
    lazy(file, module)
  }
  // the encode Worker's own lazy parts: a FLAC's tag writer, the MP3 encoder with the
  // WebAssembly its code names, the float WAV writer; the bundled AAC is the full offline
  // plan's (offline-plan.ts, aacCode)
  asset(
    'assets/worker-E.js',
    'import("./tags-T.js");import("./mp3-M.js");import("./project-media-P.js");import("./m4a-A.js")',
  )
  asset('assets/tags-T.js', '')
  asset('assets/mp3-M.js', 'new URL("rusty_mp3-W.wasm",import.meta.url)')
  asset('assets/rusty_mp3-W.wasm', '')
  asset('assets/project-media-P.js', '')
  asset('assets/m4a-A.js', '')
  Object.assign(workerImportGraph, {
    'worker:assets/worker-E.js': [
      'assets/tags-T.js',
      'assets/mp3-M.js',
      'assets/project-media-P.js',
      'assets/m4a-A.js',
    ],
    'worker:assets/tags-T.js': [],
    'worker:assets/mp3-M.js': [],
    'worker:assets/project-media-P.js': [],
    'worker:assets/m4a-A.js': [],
  })
  Object.assign(workerModuleGraph, {
    'worker:assets/tags-T.js': ['packages/audio-core/src/tags.ts'],
    'worker:assets/mp3-M.js': ['packages/audio-core/src/encoders/mp3.ts'],
    'worker:assets/project-media-P.js': ['packages/audio-core/src/project-media.ts'],
    'worker:assets/m4a-A.js': ['apps/audio/src/encode/m4a.ts'],
  })
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  for (const file of [
    'assets/write-guard-G.js',
    'assets/LabelStrip-L.js',
    'assets/ask-bitrate-B.js',
    ...Object.keys(onUse),
    'assets/tags-T.js',
    'assets/mp3-M.js',
    'assets/rusty_mp3-W.wasm',
    'assets/project-media-P.js',
  ]) {
    expect(preload.editorAssets.audio, file).toContain(file)
    expect(lists.onUse!.audio, file).toContain(file)
    expect(lists.opening!.audio, file).not.toContain(file)
  }
  expect(preload.editorAssets.audio).not.toContain('assets/m4a-A.js')
})
