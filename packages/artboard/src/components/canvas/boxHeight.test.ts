// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { boxHeight } from './boxHeight'

describe('text box height', () => {
  it('a turned text box measures its own height, not its bounding box', () => {
    const page = document.createElement('div')
    page.style.transform = 'scale(0.5)'
    const turned = document.createElement('div')
    turned.style.transform = 'rotate(-6deg)'
    const box = document.createElement('div')
    Object.assign(box.style, { height: '19.59px', paddingTop: '2px', paddingBottom: '3px' })
    turned.append(box)
    page.append(turned)
    document.body.append(page)
    // screen geometry would say otherwise (zoomed, turned); the laid-out height is the height
    box.getBoundingClientRect = () => ({ height: 49.5 }) as DOMRect
    expect(boxHeight(box)).toBeCloseTo(24.59, 5)
    box.style.boxSizing = 'border-box'
    expect(boxHeight(box)).toBeCloseTo(19.59, 5)
    page.remove()
  })
})
