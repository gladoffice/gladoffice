// SPDX-License-Identifier: MIT
// A template's size is one its category allows (docs/spec/template-semantics.md, Sizes by
// category): a 1080 × 1080 design in Presentation got past the validator once.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CATEGORY_SIZES,
  SIZE_PENDING,
  categorySizeProblem,
  loadCatalog,
  validateTemplate,
} from '../scripts/validate-core.mjs'
import { readTemplates } from '../scripts/build-library.mjs'
import { TEMPLATE_CATEGORIES } from './categories'

interface Sized {
  id: string
  category: string
  width: number
  height: number
}

const problem = (category: string, width: number, height: number) =>
  categorySizeProblem({ id: 'x', category, width, height })

describe('the size a category allows', () => {
  it('a Presentation is one of the three 16:9 sizes', () => {
    for (const [w, h] of [
      [1920, 1080],
      [1600, 900],
      [1280, 720],
    ])
      expect(problem('presentation', w, h), `${w}x${h}`).toBeNull()
    for (const [w, h] of [
      [1080, 1080],
      [1080, 1350],
      [1080, 1920],
      [1440, 1080],
      [1920, 1200],
    ])
      expect(problem('presentation', w, h), `${w}x${h}`).toContain(`${w}×${h}`)
  })

  it('every category the specs give a size refuses another size', () => {
    expect(Object.keys(CATEGORY_SIZES).sort()).toEqual([
      'mobile-app',
      'mobile-video',
      'presentation',
      'social-story',
      'vertical-post',
      'video',
      'website',
      'youtube-thumbnail',
    ])
    for (const [category, sizes] of Object.entries(CATEGORY_SIZES) as [string, string[]][]) {
      for (const size of sizes) {
        const [w, h] = size.split('x')
        // `1440x*` is any height
        const height = h === '*' ? 900 : Number(h)
        expect(problem(category, Number(w), height), `${category} ${size}`).toBeNull()
      }
      expect(problem(category, 777, 999), category).not.toBeNull()
    }
    // a video is 16:9 and a story 9:16, not the other way round
    expect(problem('video', 1080, 1920)).not.toBeNull()
    expect(problem('social-story', 1920, 1080)).not.toBeNull()
    // a website is 1440 wide at any height
    expect(problem('website', 1440, 4000)).toBeNull()
    expect(problem('website', 1280, 900)).not.toBeNull()
  })

  it("a category's own size in the category list is one it allows", () => {
    for (const category of TEMPLATE_CATEGORIES)
      expect(problem(category.id, category.width, category.height), category.id).toBeNull()
  })

  it('a category the specs give no size has none checked', () => {
    for (const category of ['poster', 'flyer', 'banner', 'card', 'social-post', 'quote'])
      expect(problem(category, 321, 123), category).toBeNull()
  })

  it('the validator refuses a template whose size its category does not allow', () => {
    const cat = loadCatalog()
    const dir = join(import.meta.dirname, '..', 'templates')
    const file = readdirSync(dir).find((f) => f.startsWith('presentation-'))!
    const t = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    const sizeErrors = (doc: unknown): string[] =>
      validateTemplate(doc, file, cat).filter((e: string) => e.includes('allows'))
    expect(sizeErrors(t)).toEqual([])
    const square = sizeErrors({ ...t, width: 1080, height: 1080 })
    expect(square).toHaveLength(1)
    expect(square[0]).toMatch(/presentation/)
  })

  it('every template in the catalogue has a size its category allows', () => {
    const all = readTemplates() as unknown as Sized[]
    const bad = all
      .filter((t) => categorySizeProblem(t) && !SIZE_PENDING.has(t.id))
      .map((t) => `${t.id} ${t.category} ${t.width}x${t.height}`)
    expect(bad).toEqual([])
    // a pending template that passes now leaves the list
    expect(
      all.filter((t) => SIZE_PENDING.has(t.id) && !categorySizeProblem(t)).map((t) => t.id),
    ).toEqual([])
  }, 120_000) // reads every template in the catalogue
})
