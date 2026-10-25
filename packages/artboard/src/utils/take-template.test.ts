// SPDX-License-Identifier: Apache-2.0
// Taking a template whole (docs/spec/editors.md, Opening PowerPoint files).
import { expect, it } from 'vitest'
import { createDocument } from './factory'
import { keepInTemplate, takeTemplate } from './take-template'
import type { Template } from '../types'

const template = {
  ...createDocument({ width: 1920, height: 1080, name: 'Pitch' }),
  category: 'presentation',
} as unknown as Template

it('taking a template renames only an untitled document', () => {
  // a new deck has the interface's untitled name, in any language
  const deck = createDocument({ width: 1920, height: 1080, name: 'Untitled presentation' })
  takeTemplate(deck, template, 'Untitled presentation')
  expect(deck.name).toBe('Pitch')
  const named = createDocument({ width: 1920, height: 1080, name: 'Board meeting' })
  takeTemplate(named, template, 'Untitled presentation')
  expect(named.name).toBe('Board meeting')
  // a document made without a name keeps the factory default as its untitled name
  const plain = createDocument({ width: 1080, height: 1080 })
  takeTemplate(plain, template)
  expect(plain.name).toBe('Pitch')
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
