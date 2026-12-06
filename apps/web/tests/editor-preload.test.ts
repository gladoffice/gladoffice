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

// MIGRATION-native-controls.md, Fields of an opening: a viewer whose entry imports its
// implementation on open finds the Select behind that implementation's LazySelect fields
it.each([
  ['ebook', '/repo/packages/ebook/src/open.svelte.ts'],
  ['video', '/repo/packages/viewer-video/src/viewer.svelte.ts'],
  // the image editor imports its start card (a new image) and frame strip (an animation) on open
  ['image', '/repo/packages/image-editor/src/StartCard.svelte'],
  ['image', '/repo/packages/image-editor/src/animation/strip.svelte.ts'],
])(
  "the %s viewer's idle list and offline copy hold the Select of its LazySelect",
  async (kind, implementation) => {
    vi.resetModules()
    const { editorSources } = await import('../config/build-env')
    const { editorPreload } = await import('../config/editor-preload')
    const { bundle, chunks } = bundleFor(editorSources)
    const chunk = (fileName: string, module: string, dynamicImports: string[] = []) => {
      const made = {
        type: 'chunk',
        fileName,
        modules: { [module]: {} },
        imports: [],
        dynamicImports,
        code: '',
      } as unknown as OutputChunk
      bundle[fileName] = made
      chunks.push(made)
    }
    // the entry imports the viewer on open; the viewer's LazySelect imports Select while idle
    ;(bundle[`assets/${kind}.js`] as OutputChunk).dynamicImports = [`assets/${kind}-open.js`]
    chunk(`assets/${kind}-open.js`, implementation, ['assets/Select.js'])
    chunk('assets/Select.js', '/repo/packages/ui/src/svelte/Select.svelte')
    const fail = (message: string): never => {
      throw new Error(message)
    }
    const preload = editorPreload(bundle, chunks, [], fail)
    const lists = JSON.parse(preload.source) as Record<string, Record<string, string[]>>
    expect(lists.likely![kind]).toContain('assets/Select.js')
    expect(preload.editorAssets[kind]).toContain('assets/Select.js')
    expect(preload.firstOpenAssets[kind]).not.toContain('assets/Select.js')
  },
)
