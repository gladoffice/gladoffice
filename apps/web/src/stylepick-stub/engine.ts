// SPDX-License-Identifier: Apache-2.0
// A stand-in for `@gladoffice/stylepick/engine` (stylepick.md §5.8), enough to see a style
// on a page: the colour option's roles on the page ground, decoration and text by role,
// and the font option's heading and body families. Pure, so it runs in the preview worker
// too. See data.ts; the real engine writes far more.
import type { ArtboardDocument, CanvasElement, StyleItem } from '@gladoffice/artboard/model'
import type {
  StyleApplied,
  StyleApplyOptions,
  StyleItems,
} from '@gladoffice/artboard/style-service'
import colourJson from '../../../../packages/stylepick/data/items/colour.json'
import styleColoursJson from '../../../../packages/stylepick/data/items/style-colours.json'
import fontsJson from '../../../../packages/stylepick/data/items/fonts.json'
import layoutJson from '../../../../packages/stylepick/data/items/layout.json'
import { DEFAULTS, STYLE_BY_ID } from './data'

const ITEMS: StyleItem[] = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'layout',
  'motion',
  'texture',
  'ornaments',
  'icons',
  'charts',
  'photos',
]

type Roles = Record<
  'ground' | 'surface' | 'text' | 'muted' | 'primary' | 'accent' | 'accent2' | 'line',
  string
>
interface Font {
  family: string
  weight: number
}
type Option<V> = { id: string; name: Record<string, string>; values: V }

const COLOURS = new Map(
  [
    ...(colourJson as unknown as Option<{ light: Roles; dark: Roles }>[]),
    ...(styleColoursJson as unknown as Option<{ light: Roles; dark: Roles }>[]),
  ].map((o) => [o.id, o]),
)
const FONTS = new Map(
  (fontsJson as unknown as Option<{ heading: Font; body: Font }>[]).map((o) => [o.id, o]),
)
const LAYOUTS = new Map((layoutJson as unknown as Option<unknown>[]).map((o) => [o.id, o]))

export interface StubStyle {
  id: string
  name: string
  version: number
  items: Record<StyleItem, string>
  values: {
    colour: { light: Roles; dark: Roles }
    fonts: { heading: Font; body: Font }
    layout: unknown
  }
}

export function resolveStyle(id: string, items?: StyleItems): StubStyle {
  const defaults = DEFAULTS[id]
  if (!defaults && !(items && ITEMS.every((item) => items[item])))
    throw new Error(`Unknown style "${id}"`)
  const chosen = Object.fromEntries(
    ITEMS.map((item) => [item, items?.[item] ?? defaults?.[item]?.[0] ?? '']),
  ) as Record<StyleItem, string>
  const colour = COLOURS.get(chosen.colour)
  const fonts = FONTS.get(chosen.fonts)
  if (!colour) throw new Error(`Unknown colour option "${chosen.colour}"`)
  if (!fonts) throw new Error(`Unknown fonts option "${chosen.fonts}"`)
  return {
    id,
    name: STYLE_BY_ID.get(id)?.name.en ?? id,
    version: 1,
    items: chosen,
    values: {
      colour: colour.values,
      fonts: fonts.values,
      layout: LAYOUTS.get(chosen.layout)?.values,
    },
  }
}

const HEADING = new Set(['title', 'heading', 'brand', 'subtitle', 'name', 'stat', 'quote'])
const MUTED = new Set(['subtitle', 'caption', 'attribution', 'footer', 'stat-label', 'page-number'])
const PRIMARY = new Set(['eyebrow', 'stat'])

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})/i.exec(hex)
  if (!m) return 1
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1]!.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

export function applyStyle(
  input: ArtboardDocument,
  style: StubStyle,
  options: StyleApplyOptions = {},
): StyleApplied {
  const doc = structuredClone(input)
  const refit: string[] = []
  const { fonts } = style.values
  const pages = options.pages ?? doc.pages.map((_, i) => i)
  for (const index of pages) {
    const page = doc.pages[index]
    if (!page) continue
    const ground =
      typeof page.background === 'string' ? page.background : page.background?.stops?.[0]?.color
    const set =
      ground && luminance(ground) < 0.179 ? style.values.colour.dark : style.values.colour.light
    page.background = set.ground
    const visit = (el: CanvasElement) => {
      if (el.custom?.length) return
      if (el.type === 'group') return el.children.forEach(visit)
      if (el.type === 'text' && el.role) {
        const font = HEADING.has(el.role) ? fonts.heading : fonts.body
        if (el.fontFamily !== font.family) refit.push(el.id)
        el.fontFamily = font.family
        el.color = PRIMARY.has(el.role) ? set.primary : MUTED.has(el.role) ? set.muted : set.text
      } else if (el.type === 'shape' && el.deco) {
        if (el.deco === 'ground') el.fill = set.ground
        else if (el.deco === 'accent') el.fill = set.primary
        else if (el.deco === 'card') el.fill = set.surface
        else if (el.deco !== 'drawing' && el.deco !== 'ornament' && el.deco !== 'texture')
          el.stroke = set.line
      } else if (el.type === 'line' && el.deco && el.deco !== 'drawing') el.stroke = set.line
    }
    page.elements.forEach(visit)
  }
  doc.style = { id: style.id, items: style.items, version: style.version }
  return { doc, refit, reicon: [] }
}
