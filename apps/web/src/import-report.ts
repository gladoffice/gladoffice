// SPDX-License-Identifier: Apache-2.0
// What the strip above a Slides tab (or a design converted from Visio or Publisher) says
// about an opened .pptx (docs/spec/editors.md, Opening PowerPoint files). Codes come from docs/spec/pptx-mapping.md.
import type { ImportSummary } from '@gladoffice/platform'
import type { ShellKey } from './i18n/en'

/** report codes by their first part, grouped for people */
const DETAIL_KEYS: Record<string, ShellKey> = {
  text: 'importText',
  shape: 'importShapes',
  fill: 'importShapes',
  stroke: 'importShapes',
  effect: 'importShapes',
  line: 'importLines',
  picture: 'importPictures',
  table: 'importTables',
  chart: 'importCharts',
  animation: 'importAnimations',
  transition: 'importSlides',
  slide: 'importSlides',
  background: 'importSlides',
  object: 'importObjects',
}

interface ImportStrip {
  /** the first line: PowerPoint, or the product a converted file came from */
  headline: { key: ShellKey; values?: { format: string } }
  /** what looks different, with 1-based slide numbers */
  details: Array<{ key: ShellKey; slides: number[] }>
  /** fonts the app cannot draw, shown in a similar font (PowerPoint's missing-font notice) */
  fonts: string[]
}

/** The strip for a summary, or null when the deck shows as it is. */
export function importStrip(summary: ImportSummary | undefined): ImportStrip | null {
  if (!summary) return null
  const groups = new Map<ShellKey, Set<number>>()
  for (const item of summary.items) {
    if (item.severity === 'info') continue
    const key = DETAIL_KEYS[item.code.split('.')[0]!] ?? 'importObjects'
    const slides = groups.get(key) ?? new Set()
    slides.add(item.slide + 1)
    groups.set(key, slides)
  }
  // what the editor cannot edit yet shows as a picture or placeholder
  for (const r of summary.compat) {
    const slides = groups.get('importObjects') ?? new Set()
    slides.add(r.slide + 1)
    groups.set('importObjects', slides)
  }
  const details = [...groups].map(([key, slides]) => ({
    key,
    slides: [...slides].sort((a, b) => a - b),
  }))
  const fonts = summary.fonts ?? []
  const headline = summary.source
    ? { key: 'importImportedFrom' as const, values: { format: summary.source } }
    : { key: 'importImported' as const }
  return details.length || fonts.length ? { headline, details, fonts } : null
}

/**
 * A list in the reader's language with its separators ("1, 3 and 5" in English):
 * conjunction lists separate items everywhere, unit lists do not in Chinese.
 */
export function readableList(lang: string, items: string[]): string {
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(items)
}
