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
