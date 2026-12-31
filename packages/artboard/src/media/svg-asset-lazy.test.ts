// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
// The SVG asset converter is no part of a first open (docs/spec/svg-asset-library.md, 11):
// only the SVG assets source's module imports it, and that module is only ever imported
// dynamically. The web build's budgets check the chunks (tools/check-web-build.mjs).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('..', import.meta.url))
const files = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.(ts|svelte)$/.test(name) && !/\.test\./.test(name)) out.push(p)
  }
  return out
}
const sources = files(SRC).map((file) => ({
  file: relative(SRC, file),
  text: readFileSync(file, 'utf8'),
}))
/** the files that import `module` statically (an `import … from`, or a bare `import '…'`) */
const staticImporters = (module: string) =>
  sources
    .filter(({ text }) =>
      new RegExp(`(?:from|^\\s*import)\\s+'[./]*(?:[\\w-]+/)*${module}'`, 'm').test(text),
    )
    .map(({ file }) => file)

it('the converter loads only when an asset is inserted, the swatch controls only when one is selected', () => {
  expect(staticImporters('svg-asset-native').sort()).toEqual([
    'media/svg-asset-motion.ts',
    'media/svgAssets.ts',
  ])
  // the motions' code comes with an insert that asks for one, or the Motion menu's first opening
  expect(staticImporters('svg-asset-motion')).toEqual([])
  expect(staticImporters('svgAssets')).toEqual([])
  // the places that insert one reach it with a dynamic import
  const dynamic = sources.filter(({ text }) => /import\('[./]+(?:media\/)?svgAssets'\)/.test(text))
  expect(dynamic.map(({ file }) => file).sort()).toEqual([
    'agent/surface.ts',
    'components/canvas/placeholders.ts',
    'components/panels/UploadsPanel.svelte',
    'components/toolbar/ContextToolbar.svelte',
    'library-insert.ts',
  ])
  // the swatch controls and the recolour rule load with it, never with the toolbar
  expect(staticImporters('AssetSwatches.svelte')).toEqual(['media/svgAssets.ts'])
  expect(staticImporters('assetSwatches')).toEqual(['components/toolbar/AssetSwatches.svelte'])
  expect(staticImporters('AssetMotionMenu.svelte')).toEqual([
    'components/toolbar/AssetSwatches.svelte',
  ])
  const toolbar = sources.find(({ file }) => file === 'components/toolbar/ContextToolbar.svelte')!
  expect(toolbar.text).not.toMatch(
    /from '[^']*(?:AssetSwatches\.svelte|assetSwatches|ui\/swatches)'/,
  )
})
