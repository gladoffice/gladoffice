// SPDX-License-Identifier: Apache-2.0
// editor-preload.json from an in-memory chunk graph (config/editor-preload.ts): an editor whose
// feature switch is off is in no list, even when the registry names on-use parts for it.
import type { OutputBundle, OutputChunk } from 'rollup'
import { afterEach, expect, it, vi } from 'vitest'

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
    code: 'new URL("import-worker-W.js",import.meta.url)',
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
      'packages/zip-gate/src/central-directory.ts',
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
  expect(offline).not.toContain('assets/piano-P.js')
  expect(preload.firstOpenAssets.music).not.toContain('assets/index-Z.js')
})

it("a new Docs file made offline finds the .docx build Worker's lazy parts (field check, OOXML repair)", async () => {
  vi.resetModules()
  const { editorSources } = await import('../config/build-env')
  const { workerImportGraph, workerModuleGraph } = await import('../config/capture-worker-graph')
  const { editorPreload } = await import('../config/editor-preload')
  const { bundle, chunks } = bundleFor(editorSources)
  const asset = (fileName: string, source: string) =>
    (bundle[fileName] = { type: 'asset', fileName, source } as unknown as OutputBundle[string])
  const docs = bundle['assets/docs.js'] as OutputChunk
  docs.code = 'new URL("docx-build.worker-D.js",import.meta.url)'
  asset('assets/docx-build.worker-D.js', 'import("./field-check-F.js");import("./repair-R.js")')
  asset('assets/field-check-F.js', '')
  asset('assets/repair-R.js', '')
  Object.assign(workerImportGraph, {
    'worker:assets/docx-build.worker-D.js': ['assets/field-check-F.js', 'assets/repair-R.js'],
    'worker:assets/field-check-F.js': [],
    'worker:assets/repair-R.js': [],
  })
  Object.assign(workerModuleGraph, {
    'worker:assets/field-check-F.js': ['packages/docs-core/src/editor/convert/field-check.ts'],
    'worker:assets/repair-R.js': ['packages/ooxml-repair/src/index.ts'],
  })
  const fail = (message: string): never => {
    throw new Error(message)
  }
  const preload = editorPreload(bundle, chunks, [], fail)
  const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
  for (const file of ['assets/field-check-F.js', 'assets/repair-R.js']) {
    expect(preload.editorAssets.docs, file).toContain(file)
    expect(lists.onUse!.docs, file).toContain(file)
    expect(lists.opening!.docs, file).not.toContain(file)
  }
})
