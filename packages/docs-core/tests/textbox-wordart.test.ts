// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md section 3: a floating WordArt textbox (a body
// watermark) draws its string stretched to the box, like the header watermark.
import { beforeAll, expect, it, vi } from 'vitest'
import { DOMSerializer } from '@tiptap/pm/model'
import type { TextboxDisplay } from '@gladoffice/docx-engine'
import { renderTextboxSpec } from '../src/editor/protected-render'

beforeAll(() => {
  // jsdom has no canvas: the WordArt measures its glyph ink with one
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        font: '',
        measureText: () => ({
          width: 300,
          actualBoundingBoxLeft: 0,
          actualBoundingBoxRight: 300,
          actualBoundingBoxAscent: 70,
          actualBoundingBoxDescent: 0,
          fontBoundingBoxDescent: 21,
        }),
      }) as never,
  )
})

const box = (wordArt: TextboxDisplay['wordArt']): TextboxDisplay => ({
  paras: [{ runs: [{ text: 'DEMO', sizeHalfPoints: 12 }], align: 'center' }],
  readOnly: true,
  widthPx: 600,
  heightPx: 140,
  floating: true,
  behind: true,
  rotDeg: 315,
  nowrap: true,
  ...(wordArt ? { wordArt } : {}),
})

const render = (b: TextboxDisplay): HTMLElement =>
  DOMSerializer.renderSpec(document, renderTextboxSpec(b) as never).dom as HTMLElement

it('a WordArt textbox renders the stretched SVG string instead of its paragraphs', () => {
  const dom = render(box({ text: 'DEMO', colorHex: 'e4e4e4', opacity: 0.5, fontFamily: 'Arial' }))
  expect(dom.querySelector('.doc-textbox-para')).toBeNull()
  const svg = dom.querySelector('svg')
  expect(svg?.namespaceURI).toBe('http://www.w3.org/2000/svg')
  expect(svg?.getAttribute('viewBox')).toBe('0 0 600 140')
  const text = svg?.querySelector('text')
  expect(text?.textContent).toBe('DEMO')
  // a line of 300 x 100 on 600 x 140, its descent at the foot
  expect(text?.getAttribute('transform')).toBe('scale(2 1.4) translate(0 79)')
  expect(text?.getAttribute('fill')).toBe('#e4e4e4')
  expect(text?.getAttribute('fill-opacity')).toBe('0.5')
  expect(dom.getAttribute('style')).toContain('rotate(315deg)')
  // an ordinary text box keeps its paragraphs
  expect(render(box(undefined)).querySelector('.doc-textbox-para')).not.toBeNull()
})

it('a trimmed WordArt and one with small letters fill the box with their ink', () => {
  const dom = render(box({ text: 'DEMO', colorHex: 'e4e4e4', opacity: 0.5, trim: true }))
  expect(dom.querySelector('svg text')?.getAttribute('transform')).toBe(
    'scale(2 2) translate(0 70)',
  )
  const other = render(box({ text: 'Demo', colorHex: 'e4e4e4', opacity: 0.5 }))
  expect(other.querySelector('svg text')?.getAttribute('transform')).toBe(
    'scale(2 2) translate(0 70)',
  )
})

it('the WordArt SVG carries the outline and fill opacity', () => {
  const dom = render(
    box({
      text: 'DRAFT',
      colorHex: 'FFFFFF',
      opacity: 1,
      strokeHex: '000000',
      strokeWidthPx: 1,
    }),
  )
  const text = dom.querySelector('svg text')
  expect(text?.getAttribute('stroke')).toBe('#000000')
  expect(text?.getAttribute('stroke-width')).toBe('1')
  expect(text?.getAttribute('vector-effect')).toBe('non-scaling-stroke')
  expect(text?.getAttribute('fill-opacity')).toBe('1')
  // a hostile colour never reaches the SVG
  const hostile = render(
    box({ text: 'X', colorHex: 'red;fill:url(x)', opacity: 1, strokeHex: '"><script>' }),
  )
  expect(hostile.querySelector('svg text')?.getAttribute('fill')).toBe('#c0c0c0')
  expect(hostile.querySelector('svg text')?.getAttribute('stroke')).toBe('#000000')
})

// fdo69616's right box: the text stood at the left
it('a right-to-left paragraph of a text box starts at the right', () => {
  const dom = render({ paras: [{ runs: [{ text: 'right' }], bidi: true, indentLeft: 200 }] })
  const para = dom.querySelector<HTMLElement>('.doc-textbox-para')!
  expect(para.dir).toBe('rtl')
  expect(para.style.getPropertyValue('margin-inline-start')).toBe('10pt')
  // right-to-left through its style or the document's defaults
  const inherited = render({ paras: [{ runs: [{ text: 'right' }], bidiInherited: true }] })
  expect(inherited.querySelector<HTMLElement>('.doc-textbox-para')!.dir).toBe('rtl')
})

it('turned text runs down or up its box, in lines as long as the box is high', async () => {
  const { textboxBoxStyle } = await import('../src/editor/protected-render')
  const style = (vert?: TextboxDisplay['vert']) =>
    textboxBoxStyle({ paras: [], widthPx: 40, minHeightPx: 200, vert })
  expect(style('vert')).toContain('writing-mode:vertical-rl;text-orientation:sideways;height:200px')
  expect(style('vert270')).toContain('writing-mode:sideways-lr;height:200px')
  expect(style()).not.toMatch(/writing-mode|height/)
})

it('a line shape draws its own width and Word dash pattern', async () => {
  const { textboxBoxStyle } = await import('../src/editor/protected-render')
  const style = textboxBoxStyle({
    paras: [],
    prst: 'line',
    borderColor: '000000',
    widthPx: 200,
    heightPx: 16,
    borderWidthPx: 10,
    lineDash: 'lgDash',
  })
  const svg = decodeURIComponent(/data:image\/svg\+xml,([^")]+)/.exec(style)![1]!)
  expect(svg).toContain('stroke-width="10"')
  expect(svg).toContain('stroke-dasharray="80 30"')
})
