// SPDX-License-Identifier: Apache-2.0
// Artboard capabilities (docs/spec/architecture.md, Artboard capabilities): the packages
// that depend on artboard are reached only through the loaders the host registers.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, vi } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
const HOSTED = /['"]@gladoffice\/(templates|pptx-artboard|svg|image-editor)(?:\/[^'"]*)?['"]/g

/**
 * Files not converted yet, each with the packages it still imports: Svelte components the
 * Tailwind removal is rewriting. Each moves to its getter (`svgAssetPicker()`,
 * `svgSamples()`, `imageEditor()`) after that merge, and leaves this list.
 */
const TEMPORARY: Record<string, string[]> = {
  'src/components/dialogs/RemoveBackgroundDialog.svelte': ['image-editor'],
  'src/components/panels/UploadsPanel.svelte': ['svg'],
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.(?:ts|js|svelte)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : []
  })
}

it('artboard reaches templates, PowerPoint, SVG and the picture editor only through registered capabilities', () => {
  const found: Record<string, string[]> = {}
  for (const file of sources(join(root, 'src'))) {
    const text = readFileSync(file, 'utf8')
    const names = [...new Set([...text.matchAll(HOSTED)].map((m) => m[1]!))].sort()
    if (names.length) found[relative(root, file).replaceAll('\\', '/')] = names
  }
  expect(found).toEqual(TEMPORARY)
  // a package stays a dependency only while a file not converted yet imports it
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>
  }
  const still = new Set(Object.values(TEMPORARY).flat())
  const declared = ['templates', 'pptx-artboard', 'svg', 'image-editor'].filter(
    (name) => `@gladoffice/${name}` in manifest.dependencies,
  )
  expect(declared.sort()).toEqual([...still].sort())
})

it('a capability used before registration names itself', async () => {
  vi.resetModules()
  const { imageEditor } = await import('../src/host/capabilities')
  await expect(imageEditor()).rejects.toThrow(/"imageEditor" is not registered/)
})

it('a registered capability loads on its first use, not at registration', async () => {
  vi.resetModules()
  const { registerArtboardCapabilities, svgArtwork } = await import('../src/host/capabilities')
  const artwork = { artworkClock: () => null, lottieToSvg: () => ({ svg: '', warnings: [] }) }
  const loader = vi.fn(async () => artwork)
  registerArtboardCapabilities({ svgArtwork: loader })
  expect(loader).not.toHaveBeenCalled()
  await expect(svgArtwork()).resolves.toBe(artwork)
  expect(loader).toHaveBeenCalledTimes(1)
})
