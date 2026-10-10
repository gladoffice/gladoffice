// SPDX-License-Identifier: Apache-2.0
// What the strip above a Slides tab says about an opened .pptx (docs/spec/editors.md,
// Opening PowerPoint files). Codes come from docs/spec/pptx-mapping.md.
import type { ImportSummary } from '@gladoffice/platform'
import type { ShellKey } from './i18n/en'

export const COMPAT_KEYS: Record<string, ShellKey> = {
  chart: 'compat_chart',
  smartart: 'compat_smartart',
  ole: 'compat_ole',
  'unknown-object': 'compat_object',
  media: 'compat_media',
  'complex-table': 'compat_table',
  'text-layout': 'compat_text',
  animation: 'compat_animation',
  morph: 'compat_morph',
}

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

export interface ImportStrip {
  /** `compat`: opened in compatibility mode; `imported`: the new Slides shows it differently */
  kind: 'compat' | 'imported'
  /** what needs compatibility mode (keys), empty when the user chose it */
  features: ShellKey[]
  /** what looks different, with 1-based slide numbers */
  details: Array<{ key: ShellKey; slides: number[] }>
  /** fonts the app cannot draw, shown in a similar font (PowerPoint's missing-font notice) */
  fonts: string[]
}

/**
 * The strip for a summary, or null without one. A deck the new Slides shows as it is
 * still gets the strip: it is where the user can choose compatibility mode.
 */
export function importStrip(summary: ImportSummary | undefined): ImportStrip | null {
  if (!summary) return null
  const features = [...new Set(summary.compat.map((r) => COMPAT_KEYS[r.code] ?? 'compat_object'))]
  if (summary.mode === 'compat') return { kind: 'compat', features, details: [], fonts: [] }
  const groups = new Map<ShellKey, Set<number>>()
  for (const item of summary.items) {
    if (item.severity === 'info') continue
    const key = DETAIL_KEYS[item.code.split('.')[0]!] ?? 'importObjects'
    const slides = groups.get(key) ?? new Set()
    slides.add(item.slide + 1)
    groups.set(key, slides)
  }
  // a deck opened in the new Slides on purpose loses what compatibility mode would keep
  for (const r of summary.compat) {
    const slides = groups.get('importObjects') ?? new Set()
    slides.add(r.slide + 1)
    groups.set('importObjects', slides)
  }
  const details = [...groups].map(([key, slides]) => ({
    key,
    slides: [...slides].sort((a, b) => a - b),
  }))
  return { kind: 'imported', features, details, fonts: summary.fonts ?? [] }
}

/**
 * A list in the reader's language with its separators ("1, 3 and 5" in English):
 * conjunction lists separate items everywhere, unit lists do not in Chinese.
 */
export function readableList(lang: string, items: string[]): string {
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(items)
}
