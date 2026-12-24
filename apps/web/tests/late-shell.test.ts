// SPDX-License-Identifier: Apache-2.0
import type { OutputBundle } from 'rollup'
import { expect, it } from 'vitest'
import { LARGE, lateShell } from '../config/late-shell'

/** file → [its module, static imports, import()s, characters of code] */
type Graph = Record<string, [string, string[]?, string[]?, number?]>

const bundleOf = (graph: Graph) =>
  Object.fromEntries(
    Object.entries(graph).map(
      ([fileName, [module, imports = [], dynamicImports = [], size = 10]]) => [
        fileName,
        {
          type: 'chunk',
          fileName,
          facadeModuleId: module,
          modules: { [module]: {} },
          imports,
          dynamicImports,
          code: 'x'.repeat(size),
        },
      ],
    ),
  ) as unknown as OutputBundle

const graph: Graph = {
  'home.js': ['/r/apps/web/index.html', ['base.js'], ['save.js', 'docs.js', 'dock.js']],
  'base.js': ['/r/packages/platform/src/platform.ts', [], ['guard.js']],
  'guard.js': ['/r/packages/platform/src/write-guard.ts', ['zip.js'], ['words.js', 'words-de.js']],
  'zip.js': ['/r/packages/platform/src/zip.ts'],
  'words.js': ['/r/packages/ui/src/words.ts'],
  'words-de.js': ['/r/packages/ui/src/words/de.ts'],
  'save.js': ['/r/apps/web/src/versions/store.ts'],
  'docs.js': ['/r/apps/docs/src/web/index.ts', [], ['docs-late.js']],
  'docs-late.js': ['/r/apps/docs/src/web/print.ts'],
  'dock.js': ['/r/apps/web/src/components/AgentDock.svelte', [], ['dock-late.js']],
  'dock-late.js': ['/r/apps/web/src/dock-late.ts'],
}
const walk = (changes: Graph = {}) =>
  lateShell(bundleOf({ ...graph, ...changes }), ['home.js'], new Set(['docs.js']))

it('what the shell can load late is precached, up to the editors, other languages and the parts left out', () => {
  const { files, errors } = walk()
  expect(files.sort()).toEqual(['guard.js', 'save.js', 'words.js', 'zip.js'])
  expect(errors).toEqual([])
})

it('a large late part that neither list names fails the build', () => {
  const { errors } = walk({ 'zip.js': ['/r/packages/platform/src/zip.ts', [], [], LARGE] })
  expect(errors).toHaveLength(1)
  expect(errors[0]).toContain(
    '/packages/platform/src/write-guard.ts late (guard.js, 40 KB, from base.js)',
  )
  const settings: Graph = {
    'save.js': ['/r/apps/web/src/components/SettingsDialog.svelte', [], [], LARGE + 1],
  }
  expect(walk(settings).errors).toEqual([])
})
