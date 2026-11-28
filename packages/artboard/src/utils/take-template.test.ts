// SPDX-License-Identifier: Apache-2.0
// Taking a template whole (docs/spec/editors.md, Opening PowerPoint files).
import { expect, it } from 'vitest'
import { createDocument, createShape } from './factory'
import { keepInTemplate, takeTemplate } from './take-template'
import type { Template } from '../types'

const template = {
  ...createDocument({ width: 1920, height: 1080, name: 'Pitch' }),
  category: 'presentation',
} as unknown as Template

it('taking a template never renames the document', () => {
  // docs/spec/shell.md, Names never come from a template (owner decision, 2026-11-25)
  const deck = createDocument({ width: 1920, height: 1080, name: 'Unbenannte Präsentation' })
  takeTemplate(deck, template)
  expect(deck.name).toBe('Unbenannte Präsentation')
  const named = createDocument({ width: 1920, height: 1080, name: 'Board meeting' })
  takeTemplate(named, template)
  expect(named.name).toBe('Board meeting')
  expect(named.pages).toHaveLength(template.pages.length)
})

it('keeping content in a template on every page takes its style and drops the old design items', () => {
  // docs/spec/template-semantics.md, The template's style (owner decision, 2026-10-25)
  const page = createDocument({ width: 1920, height: 1080 }).pages[0]!
  const deck = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'deck' as const,
    design: { items: { colour: 'ocean' }, version: 1 },
    theme: { colors: {} as never, fonts: { major: 'Inter', minor: 'Inter' } },
  }
  keepInTemplate(deck, [page], 'pitch')
  expect(deck.pages).toEqual([page])
  expect(deck).toMatchObject({ template: 'pitch' })
  expect(deck.design).toBeUndefined()
  expect(deck.theme).toBeUndefined()
  // a design's theme is not the items': only a deck's goes with them
  const design = {
    ...createDocument({ width: 1080, height: 1080 }),
    kind: 'design' as const,
    design: { items: { fonts: 'fonts-a' }, version: 1 },
    theme: { colors: {} as never, fonts: { major: 'Inter', minor: 'Inter' } },
  }
  keepInTemplate(design, [page], 'poster')
  expect(design.design).toBeUndefined()
  expect(design.theme).toBeDefined()
})

it('taking a template keeps its fly-through on the copied sections and slides', () => {
  // docs/spec/fly-through.md, 4.1: a fly-through's stops are keyed by the sections' and slides'
  // ids, which the copy renews (owner report, 2026-11-27: a website's model never turned)
  const section = (id: string, y: number) => ({
    ...createShape({ y }),
    id,
    role: 'section' as const,
  })
  const site = createDocument({ width: 1440, height: 900 })
  site.pages[0]!.elements = [section('hero', 0), section('end', 900)]
  site.pages[0]!.flyThrough = {
    kind: 'strip',
    stops: { hero: { ease: 'out' }, end: { ease: 'in' } },
  } as never
  const web = { ...site, category: 'website' } as unknown as Template
  const into = createDocument({ width: 1440, height: 900 })
  takeTemplate(into, web)
  const ids = into.pages[0]!.elements.map((e) => e.id)
  expect(ids).not.toContain('hero')
  expect(Object.keys(into.pages[0]!.flyThrough!.stops!)).toEqual(ids)
  // a deck's fly-through, keyed by its slides
  const deck = { ...createDocument({ width: 1920, height: 1080 }), category: 'presentation' }
  deck.pages = [deck.pages[0]!, { ...deck.pages[0]!, id: 'two' }]
  const [a, b] = deck.pages.map((p) => p.id)
  ;(deck as { flyThrough?: unknown }).flyThrough = { kind: 'road', stops: { [a!]: {}, [b!]: {} } }
  const slides = createDocument({ width: 1920, height: 1080 })
  takeTemplate(slides, deck as unknown as Template)
  expect(Object.keys(slides.flyThrough!.stops!)).toEqual(slides.pages.map((p) => p.id))
})
