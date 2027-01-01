// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions, pictureFilterCss } from '@gladoffice/docs-core/editor/extensions'
import {
  connectorCss,
  shapeBackgroundImage,
  shapePaths,
  shapeTextInsetsPx,
} from '@gladoffice/docs-core/editor/shape-svg'
import { textboxBoxStyle } from '@gladoffice/docs-core/editor/protected-render'

function decodedSvg(url: string | null): string {
  expect(url).toBeTruthy()
  return decodeURIComponent(url!.slice('url("data:image/svg+xml,'.length, -2))
}

describe('fills and adjustments of docs shapes', () => {
  const gradient = {
    of: '800080',
    angle: 90,
    stops: [
      { at: 0, hex: 'FF0000', alpha: 0.5 },
      { at: 1, hex: '0000FF' },
    ],
  }
  const base = { paras: [], widthPx: 200, heightPx: 100, fill: '800080' }

  it('a gradient is painted until the fill is another colour', () => {
    const style = textboxBoxStyle({ ...base, gradient })
    expect(style).toContain('linear-gradient(180deg,rgba(255,0,0,0.5) 0%,#0000FF 100%)')
    expect(textboxBoxStyle({ ...base, fill: '00FF00', gradient })).toContain(
      'background-color:#00FF00',
    )
    const svg = decodedSvg(
      shapeBackgroundImage('star5', 200, 100, '800080', undefined, { gradient }),
    )
    expect(svg).toContain('x1="99" y1="-1" x2="99" y2="99"')
    expect(svg).toContain('fill="url(#g)"')
    expect(
      decodedSvg(shapeBackgroundImage('star5', 200, 100, '00FF00', undefined, { gradient })),
    ).toContain('fill="#00FF00"')
  })

  it('a clear fill lets what is behind it show', () => {
    expect(textboxBoxStyle({ ...base, fillAlpha: 0.25 })).toContain('rgba(128,0,128,0.25)')
    expect(
      decodedSvg(shapeBackgroundImage('star5', 200, 100, '800080', undefined, { fillAlpha: 0.25 })),
    ).toContain('fill-opacity="0.25"')
  })

  it('a shadow falls the same way beside a turned shape, a picture or a preset', () => {
    const shadow = { xPx: 4, yPx: 0, blurPx: 2, hex: '808080', alpha: 0.5 }
    const colour = 'rgba(128,128,128,0.5)'
    expect(textboxBoxStyle({ ...base, shadow })).toContain(`box-shadow:4px 0px 2px ${colour}`)
    expect(textboxBoxStyle({ ...base, shadow, rotDeg: 90 })).toContain(
      `box-shadow:0px -4px 2px ${colour}`,
    )
    expect(textboxBoxStyle({ ...base, shadow, prst: 'star5' })).toContain(
      `filter:drop-shadow(4px 0px 2px ${colour})`,
    )
    // a glow is full in colour near the shape: half of its reach is spread
    const glow = { ...shadow, xPx: 0, blurPx: 10, glow: true as const }
    expect(textboxBoxStyle({ ...base, shadow: glow })).toContain(
      `box-shadow:0px 0px 5px 5px ${colour}`,
    )
    const half = `drop-shadow(0px 0px 5px ${colour})`
    expect(textboxBoxStyle({ ...base, shadow: glow, prst: 'star5' })).toContain(
      `filter:${half} ${half}`,
    )
    expect(textboxBoxStyle({ ...base, fill: undefined, shadow })).not.toContain('shadow')
    expect(pictureFilterCss({ grayscale: true, shadow })).toBe(
      `filter:grayscale(1) drop-shadow(4px 0px 2px ${colour})`,
    )
  })

  it('a preset is drawn with its own adjustments', () => {
    expect(shapePaths('homePlate', 200, 100, { adj: 20000 })?.main).toContain('180 0')
    expect(shapePaths('homePlate', 200, 100)?.main).toContain('150 0')
    expect(shapePaths('roundRect', 200, 100, { adj: 0 })?.main).not.toBe(
      shapePaths('roundRect', 200, 100)?.main,
    )
  })
})

describe('preset geometry coverage for docs shapes', () => {
  it.each(['triangle', 'star5', 'rightArrow', 'ellipse'])('%s has a path', (prst) => {
    const paths = shapePaths(prst, 100, 80)
    expect(paths).toBeTruthy()
    expect([paths!.main, paths!.fillOnly, paths!.strokeOnly].some(Boolean)).toBe(true)
  })
})

describe('straight connector rendering', () => {
  it('draws level at the vertical center without diag', () => {
    const svg = decodedSvg(shapeBackgroundImage('lineArrow', 200, 40, undefined, '112233'))
    expect(svg).toContain('M 0 19 L 198 19')
  })

  it('flipH reverses a level line so the arrowhead lands on the left tip', () => {
    const svg = decodedSvg(
      shapeBackgroundImage('lineArrow', 200, 40, undefined, '112233', { flipH: true }),
    )
    expect(svg).toContain('M 198 19 L 0 19')
  })

  it('diag runs corner to corner; flipV picks the rising diagonal', () => {
    const svg = decodedSvg(
      shapeBackgroundImage('lineArrow', 200, 40, undefined, '112233', {
        diag: true,
        flipV: true,
      }),
    )
    expect(svg).toContain('M 0 38 L 198 0')
  })
})

describe('arrowheads', () => {
  it("a line's arrowhead is filled in its colour and the line ends under it", () => {
    const svg = decodedSvg(
      shapeBackgroundImage('lineArrow', 202, 40, undefined, '112233', { widthPx: 2 }),
    )
    expect(svg).toContain('d="M 0 19 L 192 19" fill="none"')
    expect(svg).toMatch(/<path d="M 190 25 L 200 19 L 190 13 Z" fill="#112233" stroke="none"/)
  })

  it('an open arrowhead is two strokes', () => {
    const svg = decodedSvg(
      shapeBackgroundImage('lineArrow', 202, 40, undefined, '112233', { openArrow: true }),
    )
    expect(svg).toContain('M 0 19 L 200 19 M 193')
    expect(svg).not.toContain('Z')
  })
})

describe('flipped shapes', () => {
  const style = (flips: object) =>
    unescape(
      textboxBoxStyle({
        paras: [],
        prst: 'rightArrow',
        widthPx: 100,
        heightPx: 80,
        fill: '2E6E9E',
        ...flips,
      }),
    )
  const MIRROR = 'matrix(-1 0 0 1 98 0)'

  it('left to right: the outline is mirrored, with the text rectangle, and the text is not', () => {
    const css = style({ flipH: true })
    expect(css).toContain(MIRROR)
    expect(css).toContain('padding:24.8px 9.6px 24.8px 49.6px')
    expect(css).not.toContain('transform:')
  })

  it('top to bottom: the text turns half round with the shape', () => {
    expect(style({ flipV: true })).toContain('transform:rotate(180deg)')
    expect(style({ flipV: true })).toContain(MIRROR)
    // rot180-flipv: the text of a shape turned half round as well stands upright
    expect(style({ flipV: true, rotDeg: 180 })).not.toContain('transform:')
    expect(style({ flipV: true, flipH: true })).not.toContain(MIRROR)
  })

  it('an outline takes the width of its line', () => {
    expect(style({ borderColor: '000000', borderWidthPx: 1 })).toContain('stroke-width="1"')
  })
})

describe('bent and curved connectors', () => {
  const css = (prst: string, adjust = {}, flips = {}) =>
    decodeURIComponent(connectorCss({ prst, adjust, tail: true }, 200, 100, 'FF0000', flips))

  it('a bent connector turns where its adjust values say, also outside its box', () => {
    const drawn = css('bentConnector5', { adj1: -10000, adj2: 300000, adj3: 110000 })
    expect(drawn).toContain('M 0 0 L -20 0 L -20 300 L 220 300 L 220 100 L 200 100')
    expect(drawn).toContain('border-image-outset:7px 27px 207px 27px')
  })

  it('five legs turn in the middle by default, and far outside the box when told to', () => {
    expect(css('bentConnector5')).toContain('M 0 0 L 100 0 L 100 50 L 100 50 L 100 100 L 200 100')
    expect(css('bentConnector5', { adj2: 352630 })).toContain('L 100 352.63')
  })

  it('a flipped connector starts at the other corner', () => {
    expect(css('bentConnector2', {}, { flipH: true })).toContain('M 200 0 L 0 0 L 0 100')
  })

  it('a curved connector is one curve a corner', () => {
    expect(css('curvedConnector2')).toContain('M 0 0 C 100 0 200 50 200 100')
    expect(css('curvedConnector3')).toContain('M 0 0 C 50 0 100 25 100 50 C 100 75 150 100 200 100')
  })
})

describe('shapeTextInsetsPx', () => {
  it('ellipse uses the inscribed rectangle', () => {
    const ins = shapeTextInsetsPx('ellipse', 200, 100)!
    expect(ins.l).toBeCloseTo(200 * ((1 - Math.SQRT1_2) / 2), 5)
    expect(ins.t).toBeCloseTo(100 * ((1 - Math.SQRT1_2) / 2), 5)
  })

  it('rightArrow keeps text out of the head and above/below the shaft', () => {
    expect(shapeTextInsetsPx('rightArrow', 240, 80)).toEqual({ l: 0, t: 20, r: 40, b: 20 })
  })

  it('plain rect has no geometry insets', () => {
    expect(shapeTextInsetsPx('rect', 200, 100)).toBeNull()
  })
})

describe('textboxBoxStyle geometry padding', () => {
  it('adds the ellipse text rect to the declared insets', () => {
    const style = textboxBoxStyle({
      paras: [],
      prst: 'ellipse',
      widthPx: 200,
      heightPx: 100,
      fill: '2E6E9E',
    })
    const k = (1 - Math.SQRT1_2) / 2
    const top = Math.round((4.8 + 100 * k) * 100) / 100
    const left = Math.round((9.6 + 200 * k) * 100) / 100
    expect(style).toContain(`padding:${top}px ${left}px ${top}px ${left}px`)
  })

  it('plain textboxes keep the default insets', () => {
    const style = textboxBoxStyle({ paras: [] })
    expect(style).toContain('padding:4.8px 9.6px 4.8px 9.6px')
  })
})

async function openCallout(adjustments?: string) {
  let doc = await parseDocx(
    new Uint8Array(
      readFileSync(join(__dirname, '../../../fixtures/docs/08-textboxes-shapes.docx')),
    ),
  )
  if (adjustments) {
    const { documentXml, bodyContentStart, bodyContentEnd } = doc.internal
    doc = await parseDocx(
      await buildDocx({
        bodyXml: documentXml
          .slice(bodyContentStart, bodyContentEnd)
          .replace(
            /(<a:prstGeom prst="wedgeRoundRectCallout">)[\s\S]*?<\/a:prstGeom>/,
            `$1<a:avLst>${adjustments}</a:avLst></a:prstGeom>`,
          ),
      }),
    )
  }
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(doc.blocks) as never)
  const box = [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-textbox')].find((el) =>
    el.textContent?.includes('Callout pointing at the text'),
  )!
  return { editor, box }
}

it("opening the textboxes fixture renders Word's rounded callout pointer outside the text box", async () => {
  const { editor, box } = await openCallout()
  try {
    // Word: body 158.4 × 64.8 pt; tip (46.2, 72.9), base x 26.4..66 pt.
    expect(box.style.borderImageSource).toBeTruthy()
    const svg = decodeURIComponent(box.style.borderImageSource)
    expect(svg).toContain('viewBox="-1 -1 213 98.75"')
    expect(svg).toContain('L 87.92 86 L 61.54 96.75 L 35.17 86')
    expect(svg.match(/M /g) ?? []).toHaveLength(1)
    expect(box.style.borderImageSlice).toBe('0 fill')
    expect(box.style.borderImageOutset).toBe('1px 1px 11.75px 1px')
    expect(box.style.width).toBe('211px')
    expect(box.style.height).toBe('86px')
  } finally {
    editor.destroy()
  }
})

it('rounded callout adjustments place the pointer on every facing edge', async () => {
  for (const [x, y, point] of [
    [-100000, 0, 'L -105.5 43'],
    [100000, 0, 'L 316.5 43'],
    [0, -100000, 'L 105.5 -43'],
    [0, 100000, 'L 105.5 129'],
  ] as const) {
    const { editor, box } = await openCallout(
      `<a:gd name="adj1" fmla="val ${x}"/><a:gd name="adj2" fmla="val ${y}"/>` +
        '<a:gd name="adj3" fmla="val 25000"/>',
    )
    try {
      expect(box.style.borderImageSource).toBeTruthy()
      const svg = decodeURIComponent(box.style.borderImageSource)
      expect(svg).toContain(point)
      expect(svg).toContain('M 0 21.5 C')
      expect(svg.match(/M /g) ?? []).toHaveLength(1)
    } finally {
      editor.destroy()
    }
  }
})
