// SPDX-License-Identifier: Apache-2.0
// A stand-in for stylepick's engine in unit tests (restyle.test.ts, agent/surface.test.ts):
// a style only sets the font of every text and the colour of every icon, honouring
// `custom` and `pages` as the engine does, and a measurer whose glyph width follows the
// font, so a change of style changes how text fits.
import type { LineMeasurer } from '../keep/fit'
import { STYLE_ITEMS, type CanvasElement, type StyleItem } from '../types'
import type { StyleApplyOptions, StyleRecord, StyleService } from './service'

/** each test style's font; `items.fonts` picks another style's font */
export const STYLE_FONTS: Record<string, string> = {
  wide: 'Wide Sans',
  narrow: 'Narrow Sans',
  plain: 'Plain Sans',
}
const COLORS: Record<string, string> = { wide: '#aa0000', narrow: '#00aa00', plain: '#0000aa' }

export interface FakeCall {
  id: string
  options: StyleApplyOptions | undefined
}

export function fakeStyleService(calls: FakeCall[] = []): StyleService {
  return {
    async resolve(id, items) {
      if (!STYLE_FONTS[id]) throw new Error(`Unknown style "${id}"`)
      const all = Object.fromEntries(STYLE_ITEMS.map((k) => [k, id])) as Record<StyleItem, string>
      return { id, version: 1, items: { ...all, ...items } }
    },
    async apply(input, style: StyleRecord, options) {
      calls.push({ id: style.id, options })
      const doc = structuredClone(input)
      const font = STYLE_FONTS[style.items.fonts] ?? STYLE_FONTS[style.id]!
      const color = COLORS[style.items.colour] ?? COLORS[style.id]!
      const refit: string[] = []
      const reicon: string[] = []
      const visit = (el: CanvasElement) => {
        if (el.type === 'text' && !el.custom?.includes('fontFamily') && el.fontFamily !== font) {
          el.fontFamily = font
          refit.push(el.id)
        }
        if (
          el.type === 'image' &&
          el.generated?.kind === 'icon' &&
          !el.custom?.includes('generated') &&
          el.generated.color !== color
        ) {
          el.generated.color = color
          reicon.push(el.id)
        }
        if (el.type === 'group') el.children.forEach(visit)
      }
      const pages = options?.pages ?? doc.pages.map((_, i) => i)
      for (const i of pages) doc.pages[i]?.elements.forEach(visit)
      doc.style = { id: style.id, items: style.items, version: style.version }
      return { doc, refit, reicon }
    },
  }
}

/** glyphs 0.9 em wide in Wide Sans, 0.4 em in Narrow Sans, else 0.6 em; words never break */
export const fontWidthMeasurer: LineMeasurer = {
  lines(runs, maxWidth) {
    let lines = 1
    let x = 0
    for (const r of runs) {
      const size = Number(/([\d.]+)px/.exec(r.font)![1])
      const em = /Wide Sans/.test(r.font) ? 0.9 : /Narrow Sans/.test(r.font) ? 0.4 : 0.6
      for (const word of r.text.split(/(?<= )/)) {
        const w = word.length * em * size
        if (x > 0 && x + w > maxWidth) {
          lines++
          x = 0
        }
        x += w
      }
    }
    return lines
  },
}
