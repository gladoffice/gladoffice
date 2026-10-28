// SPDX-License-Identifier: Apache-2.0
// A stand-in for stylepick's item engine in unit tests (restyle.test.ts, agent tests): the
// fonts item only sets the font of every text and the colour item only the colour of
// every icon, honouring `custom` and `pages` as the engine does and merging the given ids
// into the record; a measurer whose glyph width follows the font, so a change of fonts
// changes how text fits.
import type { LineMeasurer } from '../keep/fit'
import type { CanvasElement, ColorScheme } from '../types'
import type { DesignApplyOptions, DesignItems, DesignService } from './service'

/** each test fonts option's family */
export const OPTION_FONTS: Record<string, string> = {
  wide: 'Wide Sans',
  narrow: 'Narrow Sans',
  plain: 'Plain Sans',
}
/** each test colour option's icon colour */
export const OPTION_COLOURS: Record<string, string> = {
  red: '#aa0000',
  green: '#00aa00',
  blue: '#0000aa',
}

export interface FakeCall {
  items: DesignItems
  options: DesignApplyOptions | undefined
}

/** the scheme the stand-in works out for any document: white and ink, deep blue and pale */
export const FAKE_SCHEME: ColorScheme = {
  light: {
    ground: '#ffffff',
    surface: '#f2f2f2',
    text: '#111111',
    muted: '#555555',
    primary: '#2255cc',
    accent: '#cc2255',
    accent2: '#cc5522',
    line: '#dddddd',
  },
  dark: {
    ground: '#101418',
    surface: '#1c2128',
    text: '#eeeeee',
    muted: '#aaaaaa',
    primary: '#88aaff',
    accent: '#ff88aa',
    accent2: '#ff9966',
    line: '#333a44',
  },
}

export function fakeDesignService(calls: FakeCall[] = []): DesignService {
  return {
    async scheme() {
      return FAKE_SCHEME
    },
    async apply(input, items, options) {
      calls.push({ items: { ...items }, options })
      // the test picker's options (`fonts-a`…) are fonts of their own name
      const font =
        items.fonts &&
        (OPTION_FONTS[items.fonts] ?? (items.fonts.startsWith('fonts-') ? items.fonts : undefined))
      const color =
        items.colour &&
        (OPTION_COLOURS[items.colour] ??
          (items.colour.startsWith('colour-') ? '#333333' : undefined))
      if (items.fonts && !font) throw new Error(`unknown fonts option ${items.fonts}`)
      if (items.colour && !color) throw new Error(`unknown colour option ${items.colour}`)
      const doc = structuredClone(input)
      const refit: string[] = []
      const reicon: string[] = []
      const visit = (el: CanvasElement) => {
        if (
          font &&
          el.type === 'text' &&
          !el.custom?.includes('fontFamily') &&
          el.fontFamily !== font
        ) {
          el.fontFamily = font
          refit.push(el.id)
        }
        if (
          color &&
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
      const photoColour = options?.photoColour ?? input.design?.photoColour
      doc.design = {
        items: { ...input.design?.items, ...items },
        version: 1,
        ...(photoColour ? { photoColour: true } : {}),
      }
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
