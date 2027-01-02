// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part G: a template of the checkout has its pictures' texts.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { altFiles } from '@gladoffice/templates/picture-alts'
import type { ImageElement } from '@gladoffice/artboard/types'
import { loadTemplate } from '../src/formats/design'
import { tempDir } from './helpers'

const h = vi.hoisted(() => ({ dir: '' }))
vi.mock('../src/resources', async (original) => ({
  ...(await original<object>()),
  templatesDir: () => h.dir,
}))

it("a template's pictures have their texts", async () => {
  const root = tempDir()
  h.dir = join(root, 'templates')
  for (const folder of [h.dir, join(root, 'src', 'library')]) mkdirSync(folder, { recursive: true })
  const picture = { id: 'kite', type: 'image', role: 'picture', src: 'asset:a.webp' }
  const template = {
    id: 'deck-a',
    lang: 'en',
    width: 9,
    height: 9,
    pages: [
      {
        elements: [
          picture,
          { ...picture, id: 'boat', src: 'asset:b.webp' },
          { ...picture, id: 'quiet', src: 'asset:c.webp' },
        ],
      },
    ],
  }
  writeFileSync(join(h.dir, 'deck-a.json'), JSON.stringify(template))
  const { langs, files } = altFiles(
    { 'a.webp': { subjectSentence: 'a red kite' } },
    { en: { 'b.webp': 'A boat', 'c.webp': '' } },
  )
  for (const [name, texts] of Object.entries({ 'index.json': { altLangs: langs }, ...files }))
    writeFileSync(join(root, 'src', 'library', name), JSON.stringify(texts))
  const loaded = await loadTemplate(
    'deck-a',
    {},
    (path) => path,
    () => {},
    () => {},
  )
  const alts = loaded.pages[0]!.elements.map((el) => (el as ImageElement).alt)
  expect(alts).toEqual(['A red kite', 'A boat', ''])
})
