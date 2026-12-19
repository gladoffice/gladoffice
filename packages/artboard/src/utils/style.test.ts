// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import { createShape, createText } from './factory'
import { applyStyle, extractStyle } from './style'

describe('copy style / paste style', () => {
  it('copies the look of text but not its content or geometry', () => {
    const src = createText({
      text: 'Source',
      fontFamily: 'Lora',
      fontSize: 40,
      color: '#ff0000',
      shadow: { x: 1, y: 2, blur: 3, color: '#000' },
      x: 5,
    })
    const dst = createText({ text: 'Target', x: 500 })
    applyStyle(dst, extractStyle(src))
    expect(dst.fontFamily).toBe('Lora')
    expect(dst.fontSize).toBe(40)
    expect(dst.color).toBe('#ff0000')
    expect(dst.shadow).toEqual(src.shadow)
    expect(dst.text).toBe('Target')
    expect(dst.x).toBe(500)
  })

  it('clears effects the source does not have', () => {
    const src = createShape({ fill: '#00ff00' })
    const dst = createShape({ shadow: { x: 0, y: 4, blur: 8, color: '#000' } })
    applyStyle(dst, extractStyle(src))
    expect(dst.shadow).toBeUndefined()
    expect(dst.fill).toBe('#00ff00')
  })

  it('only carries opacity across element types', () => {
    const src = createShape({ fill: '#123456', opacity: 0.5 })
    const dst = createText({ color: '#000000' })
    applyStyle(dst, extractStyle(src))
    expect(dst.opacity).toBe(0.5)
    expect(dst.color).toBe('#000000')
  })
})
