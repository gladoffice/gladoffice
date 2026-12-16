// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { measureMarkupBBox, releaseMarkupMeasurements } from './svg-measure'

interface Measurable {
  getBBox?: () => DOMRect
}

/** jsdom has no layout, so the stub reports the element's own `data-box`. */
function withStubbedBBox(run: () => void): void {
  const prototype = SVGElement.prototype as unknown as Measurable
  prototype.getBBox = function getBBox(this: Element): DOMRect {
    const [x, y, width, height] = (this.getAttribute('data-box') ?? '0 0 0 0')
      .split(' ')
      .map(Number)
    return { x, y, width, height } as DOMRect
  }
  try {
    run()
  } finally {
    delete prototype.getBBox
    releaseMarkupMeasurements()
  }
}

function sourceDocument(): Document {
  return new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg"><defs><rect data-box="9 9 9 9"/></defs>` +
      `<g><rect data-box="1 1 1 1"/><circle data-box="5 6 7 8"/></g></svg>`,
    'image/svg+xml',
  )
}

afterEach(() => {
  releaseMarkupMeasurements()
})

describe('measureMarkupBBox', () => {
  it('mounts a copy without scripts, handlers or remote references', () => {
    const source = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">` +
        `<script>alert(1)</script>` +
        `<image href="https://example.com/pic.png" onerror="alert(2)" width="4" height="4"/>` +
        `<g><set begin="0s" onbegin="alert(3)"/><rect data-box="1 2 3 4" xlink:href="https://example.com/x"/></g>` +
        `<foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="https://example.com/y" onerror="alert(4)"/></foreignObject>` +
        `</svg>`,
      'image/svg+xml',
    )
    const rect = source.querySelector('rect')!

    withStubbedBBox(() => {
      // The <script> keeps its slot as an empty <g>, so the index path still matches.
      expect(measureMarkupBBox('<rect/>', rect)).toEqual({ x: 1, y: 2, width: 3, height: 4 })
      const host = document.body.querySelector(':scope > svg')!
      expect(host.innerHTML).not.toContain('script')
      expect(host.innerHTML).not.toContain('onerror')
      expect(host.innerHTML).not.toContain('onbegin')
      expect(host.innerHTML).not.toContain('example.com')
      // The source document is untouched, so the importer still serialises it verbatim.
      expect(source.querySelector('script')).not.toBeNull()
      expect(source.querySelector('image')?.getAttribute('onerror')).toBe('alert(2)')
    })
  })

  it("a foreign label's stylesheet is never mounted for measuring", () => {
    const label =
      `<foreignObject width="40" height="20"><div xmlns="http://www.w3.org/1999/xhtml">` +
      `<style>button{display:none}</style>Label</div></foreignObject>`
    const source = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:red}</style>${label}` +
        `<rect data-box="1 2 3 4"/></svg>`,
      'image/svg+xml',
    )
    // read while the copy is mounted: measuring is the moment the page would pick it up
    const sheetsWhileMounted: string[] = []
    const prototype = SVGElement.prototype as unknown as Measurable
    withStubbedBBox(() => {
      const stub = prototype.getBBox!
      prototype.getBBox = function getBBox(this: Element): DOMRect {
        for (const style of document.querySelectorAll('style'))
          sheetsWhileMounted.push(style.textContent ?? '')
        return stub.call(this)
      }
      expect(measureMarkupBBox('<rect/>', source.querySelector('rect')!)).toEqual({
        x: 1,
        y: 2,
        width: 3,
        height: 4,
      })
      expect(measureMarkupBBox(label)).not.toBeNull()
    })
    expect(sheetsWhileMounted.length).toBeGreaterThan(0)
    expect(sheetsWhileMounted.join('\n')).not.toContain('display:none')
    // the drawing's own sheet is measured with it, and the source keeps the label's sheet
    expect(sheetsWhileMounted).toContain('rect{fill:red}')
    expect(source.querySelector('foreignObject style')?.textContent).toBe('button{display:none}')
  })

  it('returns null without layout and leaves no element behind', () => {
    expect(measureMarkupBBox('<rect width="10" height="10"/>')).toBeNull()
    expect(document.body.querySelector('svg')).toBeNull()
  })

  it('measures a standalone fragment when no source element is given', () => {
    withStubbedBBox(() => {
      expect(measureMarkupBBox('<rect data-box="2 3 4 5"/>')).toEqual({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      })
    })
    expect(document.body.querySelector('svg')).toBeNull()
  })

  it('locates the source element in the mounted document by its child-index path', () => {
    const source = sourceDocument()
    const circle = source.querySelector('circle')!
    withStubbedBBox(() => {
      expect(measureMarkupBBox('<circle/>', circle)).toEqual({ x: 5, y: 6, width: 7, height: 8 })
      // The mounted document is reused, not remounted, for the next element.
      const rect = source.querySelector('g > rect')!
      expect(measureMarkupBBox('<rect/>', rect)).toEqual({ x: 1, y: 1, width: 1, height: 1 })
      expect(document.body.querySelectorAll(':scope > svg')).toHaveLength(1)
    })
    expect(document.body.querySelector(':scope > svg')).toBeNull()
  })
})
