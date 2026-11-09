// SPDX-License-Identifier: MIT
// docs/spec/editors.md (Templates): search words derived from a template's pictures.
import { readFileSync } from 'node:fs'
import { TEST_INDEX, TEST_SEARCH } from './test-catalog'
import { describe, expect, it } from 'vitest'
import { artworkKinds, pageKinds } from '../scripts/detect-lang.mjs'

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'))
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
    const extras = TEST_SEARCH.extras as Record<string, { f?: string[] }>
    let checked = 0
    for (const meta of TEST_INDEX as { id: string }[]) {
      const template = read(`../templates/${meta.id}.json`)
      const found = artworkKinds(template, (name: string) => manifest[name]?.kind)
      const words = extras[meta.id]?.f ?? []
      expect(words.includes('illustrated'), meta.id).toBe(found.has('illustration'))
      if (found.has('photo')) checked++
    }
    expect(checked).toBeGreaterThan(100)
  }, 60_000)
})

// docs/spec/template-semantics.md, Page roles › Search (owner decision, 2026-11-09)
describe('page kind search words', () => {
  it("a template's telling page kinds are search words", () => {
    const template = {
      pages: [
        { role: 'title', elements: [] },
        { role: 'timeline', elements: [] },
        {
          role: 'home',
          elements: [
            { id: 's', type: 'group', role: 'section', section: 'pricing', children: [] },
            { id: 'h', type: 'group', role: 'section', section: 'hero', children: [] },
          ],
        },
        { role: 'timeline', elements: [] },
      ],
    }
    expect(pageKinds(template)).toEqual(['timeline', 'pricing'])
    // and the catalogue's search data carries them
    const extras = TEST_SEARCH.extras as Record<string, { f?: string[] }>
    let checked = 0
    for (const meta of (TEST_INDEX as { id: string }[]).slice(0, 400)) {
      const kinds = pageKinds(read(`../templates/${meta.id}.json`))
      for (const kind of kinds) expect(extras[meta.id]?.f ?? [], meta.id).toContain(kind)
      checked += kinds.length
    }
    expect(checked).toBeGreaterThan(0)
  }, 60_000)
})
