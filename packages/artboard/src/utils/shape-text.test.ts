// SPDX-License-Identifier: Apache-2.0
// Typing in a shape (docs/spec/editors/design-editing.md, PowerPoint and Canva habits).
import { describe, expect, it } from 'vitest'
import type { GroupElement, Page } from '../types'
import { createPage, createShape, createText } from './factory'
import { shapeTextOf, wrapShapeText } from './shape-text'

const shape = () =>
  createShape({ id: 's', shapeId: 'rect', x: 40, y: 50, width: 200, height: 100, rotation: 30 })

describe('typing in a shape', () => {
  it('a shape gets a centred text box grouped with it, in its place', () => {
    const page: Page = { ...createPage(), elements: [createShape({ id: 'below' }), shape()] }
    const text = createText({ id: 't', text: '', align: 'center' })
    const id = wrapShapeText(page, 's', text)!
    expect(page.elements.map((e) => e.id)).toEqual(['below', id])
    const group = page.elements[1] as GroupElement
    expect(group).toMatchObject({
      type: 'group',
      x: 40,
      y: 50,
      width: 200,
      height: 100,
      rotation: 30,
    })
    expect(group.children[0]).toMatchObject({ id: 's', x: 0, y: 0, rotation: 0 })
    expect(group.children[1]).toMatchObject({ id: 't', x: 0, y: 0, width: 200, height: 100 })
    // not a shape: nothing happens
    expect(wrapShapeText(page, 't', text)).toBeNull()
  })

  it('a shape-and-text group is found from the group or the shape', () => {
    const page: Page = { ...createPage(), elements: [shape()] }
    expect(shapeTextOf(page, 's')).toBeNull()
    const id = wrapShapeText(page, 's', createText({ id: 't', text: 'Hi' }))!
    expect(shapeTextOf(page, id)?.id).toBe('t')
    expect(shapeTextOf(page, 's')?.id).toBe('t')
    // an ordinary group of a shape and a text the other way round is not one
    const other: Page = {
      ...createPage(),
      elements: [
        {
          ...(page.elements[0] as GroupElement),
          children: [...(page.elements[0] as GroupElement).children].reverse(),
        },
      ],
    }
    expect(shapeTextOf(other, id)).toBeNull()
  })
})
