// SPDX-License-Identifier: Apache-2.0
// Agents set a picture's pixelated flag with the element ops (docs/spec/editors/design-styles.md,
// Pixel-art pictures; AI parity).
import { expect, it } from 'vitest'
import type { ArtboardDocument, ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import { applyDesignOps, describeDesign } from './design-ops'
import { designElementFields } from './design-element-fields'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function design(): ArtboardDocument {
  const doc = createDocument({ name: 'Game', width: 1920, height: 1080 })
  doc.pages[0]!.elements = [createImage({ id: 'img', src: PNG, width: 64, height: 64 })]
  return doc
}

function applied(doc: ArtboardDocument, ops: unknown[]): ArtboardDocument {
  const result = applyDesignOps(doc, ops)
  if ('failure' in result) throw new Error(`${result.failure.op}: ${result.failure.error}`)
  return result.doc
}

const element = (doc: ArtboardDocument, id: string) =>
  doc.pages[0]!.elements.find((el) => el.id === id) as ImageElement

it('updateElement and addElement set and remove pixelated, and design read shows it', () => {
  const on = applied(design(), [{ op: 'updateElement', id: 'img', set: { pixelated: true } }])
  expect(element(on, 'img').pixelated).toBe(true)
  expect(describeDesign(on).pages[0]!.elements[0]).toMatchObject({ pixelated: true })

  const off = applied(on, [{ op: 'updateElement', id: 'img', set: { pixelated: false } }])
  expect('pixelated' in element(off, 'img')).toBe(false)
  expect(describeDesign(off).pages[0]!.elements[0]).not.toHaveProperty('pixelated')

  const added = applied(design(), [
    {
      op: 'addElement',
      page: 0,
      element: { type: 'image', id: 'knight', src: PNG, width: 64, height: 96, pixelated: true },
    },
  ])
  expect(element(added, 'knight').pixelated).toBe(true)

  // a picture's field only, a boolean only
  const text = applyDesignOps(design(), [
    { op: 'addElement', page: 0, element: { type: 'text', text: 'Hi', pixelated: true } },
  ])
  expect('failure' in text && text.failure.error).toMatch(/takes no pixelated/)
  const bad = applyDesignOps(design(), [
    { op: 'updateElement', id: 'img', set: { pixelated: 'yes' } },
  ])
  expect('failure' in bad).toBe(true)

  // the guide names it
  expect(designElementFields().join('\n')).toMatch(/image: [^\n]*pixelated/)
  expect(designElementFields().join('\n')).toMatch(/pixelated: true draws/)
})
