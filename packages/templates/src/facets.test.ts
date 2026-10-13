// SPDX-License-Identifier: MIT
// docs/spec/editors.md (Templates): search words derived from a template's pictures.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { artworkKinds } from '../scripts/detect-lang.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const read = (f: string) => JSON.parse(readFileSync(join(here, f), 'utf8'))
const image = (src: string) => ({ id: src, type: 'image', src })
const kinds: Record<string, string> = { 'sea.webp': 'photo', 'ink.webp': 'illustration' }

describe('picture search words', () => {
  it('reads the kind of each picture from the asset manifest', () => {
    const template = {
      pages: [
        { elements: [image('asset:sea.webp'), image(''), image('data:image/png;base64,AA')] },
        { elements: [{ id: 'g', type: 'group', children: [image('asset:ink.webp')] }] },
      ],
    }
    expect([...artworkKinds(template, (name: string) => kinds[name])].sort()).toEqual([
      'illustration',
      'photo',
    ])
  })

  it('a photograph never makes a template illustrated', () => {
    const manifest = read('../assets/manifest.json').assets as Record<string, { kind?: string }>
    const extras = read('search-data.json') as Record<string, { f?: string[] }>
    let checked = 0
    for (const meta of read('index.json') as { id: string }[]) {
      const template = read(`../templates/${meta.id}.json`)
      const found = artworkKinds(template, (name: string) => manifest[name]?.kind)
      const words = extras[meta.id]?.f ?? []
      expect(words.includes('illustrated'), meta.id).toBe(found.has('illustration'))
      if (found.has('photo')) checked++
    }
    expect(checked).toBeGreaterThan(100)
  }, 60_000)
})
