// SPDX-License-Identifier: Apache-2.0
import type {
  ArtboardDocument,
  CanvasElement,
  DocTheme,
  TableElement,
  TextElement,
  ThemeColorSlot,
} from '../types'
import { resolveKind } from '../export/html/kind'
import { colorKey } from './color'
import { mapPageColors, mappingFn } from './recolor'

/** Office's theme (PowerPoint 2013–2024): what a deck without its own theme uses */
export const OFFICE_THEME: DocTheme = {
  name: 'Office',
  colors: {
    dk1: '#000000',
    lt1: '#ffffff',
    dk2: '#44546a',
    lt2: '#e7e6e6',
    accent1: '#4472c4',
    accent2: '#ed7d31',
    accent3: '#a5a5a5',
    accent4: '#ffc000',
    accent5: '#5b9bd5',
    accent6: '#70ad47',
    hlink: '#0563c1',
    folHlink: '#954f72',
  },
  fonts: { major: 'Calibri Light', minor: 'Calibri' },
}

export const THEME_SLOTS: readonly ThemeColorSlot[] = [
  'dk1',
  'lt1',
  'dk2',
  'lt2',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
  'hlink',
  'folHlink',
]

export const ACCENT_SLOTS: readonly ThemeColorSlot[] = THEME_SLOTS.filter((s) =>
  s.startsWith('accent'),
)

/** the deck's theme, or Office's */
export const themeOf = (doc: Pick<ArtboardDocument, 'theme'>): DocTheme => doc.theme ?? OFFICE_THEME

/**
 * The deck theme follows a recolour of the slides (docs/spec/editors.md, Themes): each of
 * `slots` takes what `fn` makes of its colour, stored opaque, so new slides and the PPTX
 * theme agree with the slides. A deck without a theme starts from Office's once one of its
 * colours moves; other kinds without a theme keep none. Fonts stay.
 */
export function mapThemeColors(
  doc: ArtboardDocument,
  fn: (color: string) => string,
  slots: readonly ThemeColorSlot[] = THEME_SLOTS,
): void {
  if (!doc.theme && resolveKind(doc) !== 'deck') return
  for (const slot of slots) {
    const now = themeOf(doc).colors[slot]
    const next = colorKey(fn(now))
    if (next && next !== colorKey(now))
      (doc.theme ??= structuredClone(OFFICE_THEME)).colors[slot] = next
  }
}

const colors = (
  dk2: string,
  lt2: string,
  accents: [string, string, string, string, string, string],
): DocTheme['colors'] => ({
  dk1: '#000000',
  lt1: '#ffffff',
  dk2,
  lt2,
  accent1: accents[0],
  accent2: accents[1],
  accent3: accents[2],
  accent4: accents[3],
  accent5: accents[4],
  accent6: accents[5],
  hlink: '#0563c1',
  folHlink: '#954f72',
})

/** the agent's `applyTheme` themes: a colour scheme and a heading and body font each */
export const THEMES: readonly DocTheme[] = [
  OFFICE_THEME,
  {
    name: 'Ocean',
    colors: colors('#03045e', '#e6f4f8', [
      '#0077b6',
      '#00b4d8',
      '#48cae4',
      '#f4a261',
      '#2a9d8f',
      '#90e0ef',
    ]),
    fonts: { major: 'Montserrat', minor: 'Open Sans' },
  },
  {
    name: 'Sunset',
    colors: colors('#3d0c11', '#fbeee6', [
      '#d00000',
      '#f48c06',
      '#ffba08',
      '#9d0208',
      '#e85d04',
      '#6a040f',
    ]),
    fonts: { major: 'Playfair Display', minor: 'Lato' },
  },
  {
    name: 'Forest',
    colors: colors('#1b4332', '#eef5ef', [
      '#2d6a4f',
      '#52b788',
      '#95d5b2',
      '#b08968',
      '#40916c',
      '#d4a373',
    ]),
    fonts: { major: 'Lora', minor: 'Source Sans 3' },
  },
  {
    name: 'Berry',
    colors: colors('#240046', '#f5eefc', [
      '#7b2cbf',
      '#c77dff',
      '#ff70a6',
      '#3c096c',
      '#e0aaff',
      '#ff9770',
    ]),
    fonts: { major: 'Poppins', minor: 'Nunito' },
  },
  {
    name: 'Terracotta',
    colors: colors('#4a1d1b', '#f8efe6', [
      '#bb4d00',
      '#e07a5f',
      '#f2cc8f',
      '#81b29a',
      '#6f1d1b',
      '#3d405b',
    ]),
    fonts: { major: 'EB Garamond', minor: 'Gelasio' },
  },
  {
    name: 'Royal',
    colors: colors('#10002b', '#eef0fb', [
      '#3a0ca3',
      '#4361ee',
      '#ffd60a',
      '#7209b7',
      '#4cc9f0',
      '#f72585',
    ]),
    fonts: { major: 'Raleway', minor: 'Roboto' },
  },
  {
    name: 'Earth',
    colors: colors('#3b2a1a', '#f3efe7', [
      '#7f4f24',
      '#a68a64',
      '#656d4a',
      '#b6ad90',
      '#936639',
      '#414833',
    ]),
    fonts: { major: 'Oswald', minor: 'Work Sans' },
  },
]

type FontFn = (family: string, el: TextElement | TableElement) => string

/** every text box's and table's font, base and runs */
function mapFonts(elements: CanvasElement[], fn: FontFn): void {
  for (const el of elements) {
    if (el.type === 'group') mapFonts(el.children, fn)
    if (el.type !== 'text' && el.type !== 'table') continue
    el.fontFamily = fn(el.fontFamily, el)
    const paragraphs =
      el.type === 'text'
        ? [el.paragraphs ?? []]
        : el.rows.flatMap((r) => r.cells.map((c) => c.paragraphs ?? []))
    for (const ps of paragraphs)
      for (const p of ps)
        for (const r of p.runs) if (r.fontFamily) r.fontFamily = fn(r.fontFamily, el)
  }
}

/**
 * Apply a theme to the whole deck (the agent's `applyTheme`; docs/spec/editors.md, Themes):
 * colours equal to one of the old theme's slots become the new theme's, text in the old
 * heading or body font (and placeholders by their role) takes the new one, and the deck
 * keeps the new theme.
 */
export function applyTheme(doc: ArtboardDocument, next: DocTheme): void {
  const old = themeOf(doc)
  const map = new Map<string, string>()
  for (const slot of THEME_SLOTS) {
    const from = colorKey(old.colors[slot])
    if (from && !map.has(from) && old.colors[slot] !== next.colors[slot])
      map.set(from, next.colors[slot])
  }
  const recolor = mappingFn(map)
  const font: FontFn = (family, el) => {
    const role = el.type === 'text' ? el.placeholder : undefined
    if (role === 'title' || family === old.fonts.major) return next.fonts.major
    if (role || family === old.fonts.minor) return next.fonts.minor
    return family
  }
  for (const page of [...doc.pages, ...(doc.masters ?? []).map((m) => m.page)]) {
    if (map.size) mapPageColors(page, recolor)
    mapFonts(page.elements, font)
  }
  doc.theme = structuredClone(next)
}
