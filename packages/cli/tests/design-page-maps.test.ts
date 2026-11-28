// SPDX-License-Identifier: Apache-2.0
import { build } from 'esbuild'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { bodyMaps } from '../design-page.mjs'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

describe("the CLI's design page", () => {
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
        bodyMaps,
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
