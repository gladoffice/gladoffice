// SPDX-License-Identifier: MIT
// A template's size is one its category allows (docs/spec/template-semantics.md, Sizes by
// category): a 1080 × 1080 design in Presentation got past the validator once.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CATEGORY_SIZES,
  categorySizeProblem,
  loadCatalog,
  validateTemplate,
} from '../scripts/validate-core.mjs'
import { TEMPLATE_CATEGORIES } from './categories'

const problem = (category: string, width: number, height: number) =>
  categorySizeProblem({ id: 'x', category, width, height })

describe('the size a category allows', () => {
  it('a Presentation is one of the three 16:9 sizes or 9:16 for a phone', () => {
    for (const [w, h] of [
      [1920, 1080],
      [1600, 900],
      [1280, 720],
      [1080, 1920],
    ])
      expect(problem('presentation', w, h), `${w}x${h}`).toBeNull()
    for (const [w, h] of [
      [1080, 1080],
      [1080, 1350],
      [900, 1600],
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
        const [w, h] = size.split('x').map(Number)
        expect(problem(category, w!, h!), `${category} ${size}`).toBeNull()
      }
      expect(problem(category, 777, 999), category).not.toBeNull()
    }
    // a video is 16:9 and a story 9:16, not the other way round
    expect(problem('video', 1080, 1920)).not.toBeNull()
    expect(problem('social-story', 1920, 1080)).not.toBeNull()
    // a website's own height is its first screen; its pages scroll
    expect(problem('website', 1440, 4000)).not.toBeNull()
    expect(problem('website', 1440, 1024)).not.toBeNull()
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

  it('a page of a fixed-size category keeps the size too', () => {
    const deck = (pages: { id: string; height?: number }[]) =>
      categorySizeProblem({ id: 'x', category: 'presentation', width: 1920, height: 1080, pages })
    expect(deck([{ id: 'p1' }, { id: 'p2', height: 1080 }])).toBeNull()
    const phone = (height?: number) =>
      categorySizeProblem({
        id: 'x',
        category: 'presentation',
        width: 1080,
        height: 1920,
        pages: [{ id: 'p1' }, { id: 'p2', height }],
      })
    expect(phone(1920)).toBeNull()
    expect(phone(1080)).toMatch(/page "p2".*1080×1080/)
    // a page's own height is the page's height (the editor reads it), so a 1920-tall page is square
    expect(deck([{ id: 'p1' }, { id: 'p2', height: 1920 }])).toMatch(/page "p2".*1920×1920/)
    const story = categorySizeProblem({
      id: 'x',
      category: 'vertical-post',
      width: 1080,
      height: 1920,
      pages: [{ id: 'p1', height: 1350 }],
    })
    expect(story).toMatch(/page "p1".*1080×1350/)
    // a website's and an app's pages scroll: any height, the width as the template's
    const scrolling = (category: string, width: number, height: number, tall: number) =>
      categorySizeProblem({ id: 'x', category, width, height, pages: [{ id: 'a', height: tall }] })
    expect(scrolling('website', 1440, 900, 3600)).toBeNull()
    expect(scrolling('mobile-app', 390, 844, 1700)).toBeNull()
    expect(scrolling('website', 1280, 900, 3600)).not.toBeNull()
  })

  it('a category named like an Object method is no category with a size', () => {
    for (const category of ['constructor', 'toString', '__proto__', 'hasOwnProperty'])
      expect(problem(category, 321, 123), category).toBeNull()
    const cat = loadCatalog()
    const dir = join(import.meta.dirname, '..', 'templates')
    const file = readdirSync(dir).find((f) => f.startsWith('presentation-'))!
    const t = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    const errors = validateTemplate({ ...t, category: 'constructor' }, file, cat)
    expect(errors.join('\n')).toMatch(/unknown category "constructor"/)
  })

  it('a pending template may keep the size it has, and get no other wrong one', () => {
    const cat = loadCatalog()
    const id = 'vertical-post-entre-rios-cloud-ronda-g11087'
    const t = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'templates', `${id}.json`), 'utf8'),
    )
    const sizeErrors = (width: number, height: number): string[] =>
      validateTemplate({ ...t, width, height }, `${id}.json`, cat).filter((e: string) =>
        e.includes('allows'),
      )
    expect(sizeErrors(1296, 1728)).toEqual([])
    expect(sizeErrors(1080, 1920)).toEqual([])
    expect(sizeErrors(1296, 1920)).toHaveLength(1)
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
    // one page 1920 px tall opens as a square slide
    const tall = sizeErrors({ ...t, pages: [{ ...t.pages[0], height: 1920 }, ...t.pages.slice(1)] })
    expect(tall).toHaveLength(1)
    expect(tall[0]).toContain(`page "${t.pages[0].id}"`)
  })
})
