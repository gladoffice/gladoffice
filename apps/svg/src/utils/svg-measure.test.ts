import { describe, expect, it } from 'vitest'
import { measureMarkupBBox } from './svg-measure'

describe('measureMarkupBBox', () => {
  it('returns null without layout and leaves no element behind', () => {
    expect(measureMarkupBBox('<rect width="10" height="10"/>')).toBeNull()
    expect(document.body.querySelector('svg')).toBeNull()
  })

  it('returns the measured box when getBBox is available', () => {
    const prototype = SVGElement.prototype as unknown as { getBBox?: () => DOMRect }
    prototype.getBBox = () => ({ x: 1, y: 2, width: 3, height: 4 }) as DOMRect
    try {
      expect(measureMarkupBBox('<rect width="3" height="4"/>')).toEqual({ x: 1, y: 2, width: 3, height: 4 })
    } finally {
      delete prototype.getBBox
    }
    expect(document.body.querySelector('svg')).toBeNull()
  })
})
