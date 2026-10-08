// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, TextElement } from '../types'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import { autoAnimate } from './auto'

const size = { width: 1000, height: 600 }
const page = (elements: CanvasElement[]) => ({ ...createPage(), elements })

describe('autoAnimate', () => {
  it('flies the largest text up first, then cascades the rest top to bottom', () => {
    const body = createText({ y: 300, fontSize: 24 })
    const title = createText({ y: 100, fontSize: 72 })
    const img = createImage({ y: 200, src: 'data:x' })
    const shape = createShape({ x: 0, y: 500, width: 100, height: 40 })
    const out = autoAnimate(page([body, title, img, shape]), size)
    const byId = new Map(out.elements.map((e) => [e.id, e.animation]))
    expect(byId.get(title.id)).toMatchObject({
      effect: 'fly-up',
      duration: 600,
      order: 0,
      trigger: 'auto',
    })
    expect(byId.get(img.id)).toMatchObject({ effect: 'zoom', duration: 700, order: 1, delay: 120 })
    expect(byId.get(body.id)).toMatchObject({ effect: 'fade', duration: 500, order: 2, delay: 120 })
    expect(byId.get(shape.id)).toMatchObject({ effect: 'fade', duration: 400, order: 3 })
  })

  it('keeps existing animations and does not mutate the input', () => {
    const own = createText({
      animation: { effect: 'wipe', duration: 900, delay: 0, trigger: 'click', order: 5 },
    })
    const other = createText({ y: 400 })
    const input = page([own, other])
    const out = autoAnimate(input, size)
    expect(out.elements[0].animation).toEqual(own.animation)
    expect(out.elements[1].animation?.order).toBe(6)
    expect((input.elements[1] as TextElement).animation).toBeUndefined()
  })

  it('leaves full-page background shapes and hidden elements alone', () => {
    const bg = createShape({ x: 0, y: 0, width: 1000, height: 580 })
    const ghost = createText({ hidden: true })
    const out = autoAnimate(page([bg, ghost]), size)
    expect(out.elements.every((e) => !e.animation)).toBe(true)
  })
})
