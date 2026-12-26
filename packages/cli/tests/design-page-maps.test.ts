// SPDX-License-Identifier: Apache-2.0
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { pageAssets } from '../design-page.mjs'
import { pageFiles } from '../src/formats/design-render'
import * as resources from '../src/resources'
import { loadFontkit } from '@gladoffice/pdf-text/faces'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

describe("the CLI's design page", () => {
  it('slide PDFs get the Office substitutes from the shipped WOFF2 files', async () => {
    using _pages = vi.spyOn(resources, 'officePageFiles').mockResolvedValue({
      file: (name) =>
        name.endsWith('.woff2')
          ? readFileSync(join(repo, 'packages/ui/src/fonts', name))
          : undefined,
    })
    const files = pageFiles({})
    const kit = await loadFontkit()
    for (const face of ['Carlito-Regular', 'LiberationSans-Bold']) {
      const font = await files(`/asset/${face}.ttf`)
      expect(font?.type).toBe('font/ttf')
      expect(kit.create(font!.bytes).postscriptName).toContain(face.split('-')[0])
    }
  })

  it('inlines the space bodies’ maps as data URLs, so a CLI video shows the planets', async () => {
    const { outputFiles } = await build({
      stdin: {
        contents:
          "import { BODY_MAPS } from './bodies/maps'; import other from './other.webp?url'; globalThis.out = { maps: BODY_MAPS, other }",
        resolveDir: join(repo, 'packages/artboard/src/fly-through/space'),
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'iife',
      logLevel: 'silent',
      loader: { '.webp': 'empty' },
      plugins: [
        pageAssets,
        // a picture elsewhere stays empty (as the page's loader leaves it)
        {
          name: 'other',
          setup(b) {
            b.onResolve({ filter: /other\.webp\?url$/ }, () => ({ path: 'other', namespace: 'x' }))
            b.onLoad({ filter: /.*/, namespace: 'x' }, () => ({
              contents: "export default ''",
              loader: 'js',
            }))
          },
        },
      ],
    })
    const run = new Function(`${outputFiles[0]!.text}; return globalThis.out`)
    const { maps, other } = run() as { maps: Record<string, string>; other: string }
    for (const name of ['earth', 'moon', 'mercury', 'mars', 'jupiter'])
      expect(maps[name], name).toMatch(/^data:image\/webp;base64,UklGR/)
    expect(other).toBe('')
  })
})
