// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createPage, createShape, createText } from '../utils/factory'
import { morphPairs } from './morph'

describe('Morph', () => {
  it('matches elements by name, then by content, each once', () => {
    const from = createPage()
    const to = createPage()
    const logo = createShape({ name: 'Logo', x: 0 })
    const title = createText({ text: 'Results', x: 10 })
    const circle = createShape({ shapeId: 'circle' })
    from.elements = [logo, title, circle, createShape({ shapeId: 'circle' })]
    const logo2 = createShape({ name: 'Logo', shapeId: 'star-5', x: 500 })
    const title2 = createText({ text: 'Results', x: 400, color: '#ff0000' })
    const circle2 = createShape({ shapeId: 'circle' })
    const fresh = createText({ text: 'New' })
    to.elements = [logo2, title2, circle2, fresh]
    expect(morphPairs(from, to).map((p) => [p.from.id, p.to.id])).toEqual([
      [logo.id, logo2.id],
      [title.id, title2.id],
      [circle.id, circle2.id],
    ])
  })
})
