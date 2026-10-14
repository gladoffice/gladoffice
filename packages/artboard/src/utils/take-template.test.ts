// SPDX-License-Identifier: Apache-2.0
// Taking a template whole (docs/spec/editors.md, Opening PowerPoint files).
import { expect, it } from 'vitest'
import { createDocument } from './factory'
import { takeTemplate } from './take-template'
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
