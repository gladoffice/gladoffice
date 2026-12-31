// SPDX-License-Identifier: Apache-2.0
// Layouts and placeholders (docs/spec/editors.md).
import { describe, expect, it } from 'vitest'
import { createPage, createText } from '../utils/factory'
import type { TextElement } from '../types'
import { applyLayout, builtinLayouts, layoutElements, layoutsOf, nextLayout } from './layouts'

describe('built-in layouts scale to the page', () => {
  it("PowerPoint's set, in its positions, on a 1920 × 1080 page", () => {
    const layouts = builtinLayouts(1920, 1080)
    expect(layouts.map((l) => l.id)).toEqual([
      'title-slide',
      'title-content',
      'section-header',
      'two-content',
      'comparison',
      'title-only',
      'blank',
    ])
    const title = layouts[1]!.placeholders[0]!
    expect(title).toMatchObject({ role: 'title', x: 132, y: 58, width: 1656, fontSize: 88 })
    // a 4:3 deck keeps the proportions
    expect(builtinLayouts(1024, 768)[1]!.placeholders[0]!.width).toBe(883)
  })

  it('a portrait slide has text to read on a phone', () => {
    const [title, body] = builtinLayouts(1080, 1920)[1]!.placeholders
    expect([title!.fontSize, body!.fontSize]).toEqual([106, 67])
  })
})

it('a built-in content placeholder is a bulleted list that shrinks on overflow', () => {
  for (const layout of builtinLayouts(1920, 1080)) {
    for (const el of layoutElements(layout)) {
      const content =
        ['title-content', 'two-content', 'comparison'].includes(layout.id) &&
        (el.placeholder === 'body' || el.placeholder === 'body2')
      expect(el.listStyle).toBe(content ? 'bullet' : undefined)
      expect(el.autofit).toBe(content ? 'shrink' : undefined)
      expect(el.autoHeight).toBe(false)
    }
  }
})

it('a deck layout keeps its own content placeholder even when it shares a built-in id', () => {
  const [layout] = layoutsOf({
    width: 1920,
    height: 1080,
    layouts: [
      {
        id: 'title-content',
        name: 'Imported layout',
        placeholders: [{ role: 'body', x: 100, y: 200, width: 400, height: 300, fontSize: 24 }],
      },
    ],
  })
  const [body] = layoutElements(layout!)
  expect(body?.listStyle).toBeUndefined()
  expect(body?.autofit).toBeUndefined()
})

describe('change layout moves placeholders by role', () => {
  it('keeps text and other elements; adds missing placeholders', () => {
    const layouts = builtinLayouts(1920, 1080)
    const page = createPage()
    page.elements = layoutElements(layouts[1]!)
    ;(page.elements[0] as TextElement).text = 'Quarterly review'
    const logo = createText({ text: 'logo', x: 10, y: 10 })
    page.elements.push(logo)
    applyLayout(page, layouts[3]!)
    expect(page.layout).toBe('two-content')
    const roles = page.elements.map((e) => (e as TextElement).placeholder ?? 'none')
    expect(roles).toEqual(['title', 'body', 'none', 'body2'])
    expect((page.elements[0] as TextElement).text).toBe('Quarterly review')
    expect(page.elements[1]).toMatchObject({ width: layouts[3]!.placeholders[1]!.width })
    expect(page.elements[2]).toBe(logo)
  })

  it('a slide after a title slide is Title and Content; otherwise the same layout', () => {
    const layouts = builtinLayouts(1920, 1080)
    expect(nextLayout(layouts, 'title-slide').id).toBe('title-content')
    expect(nextLayout(layouts, 'two-content').id).toBe('two-content')
    expect(nextLayout(layouts, undefined).id).toBe('title-content')
  })
})

describe('Reset Slide', () => {
  it('puts moved and resized placeholders back, keeping their text', async () => {
    const { resetPage } = await import('./layouts')
    const layout = builtinLayouts(1920, 1080).find((l) => l.id === 'title-content')!
    const page = {
      id: 'p',
      background: '#ffffff',
      elements: layoutElements(layout),
      layout: layout.id,
    }
    const title = page.elements[0]!
    Object.assign(title, { x: 5, y: 5, fontSize: 12, text: 'Mine', rotation: 30 })
    page.elements.splice(1, 1)
    resetPage(page, layout)
    expect(page.elements).toHaveLength(2)
    expect(page.elements[0]).toMatchObject({
      x: layout.placeholders[0]!.x,
      y: layout.placeholders[0]!.y,
      fontSize: layout.placeholders[0]!.fontSize,
      rotation: 0,
      text: 'Mine',
    })
  })
})
