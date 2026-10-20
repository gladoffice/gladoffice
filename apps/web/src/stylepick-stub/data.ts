// SPDX-License-Identifier: Apache-2.0
// Stand-ins for `@gladoffice/stylepick/picker` and `/engine` (docs/spec/editors.md, Style
// panel and picker), read straight from stylepick's data files. Only a build made with
// GLADOFFICE_STYLEPICK_STUB=1 (and its dev server) contains them; `tools/check-web-build.mjs`
// rejects them anywhere else. They go when the real entries are on next.
import stylesJson from '../../../../packages/stylepick/data/styles.json'
import taxonomyJson from '../../../../packages/stylepick/data/taxonomy.json'
import temperamentJson from '../../../../packages/stylepick/data/temperament.json'
import defaultsJson from '../../../../packages/stylepick/data/defaults.json'
import personStyles from './person-styles.json'
import type { StyleItem } from '@gladoffice/artboard/model'

export type Axis =
  'luminance' | 'nature' | 'fidelity' | 'intensity' | 'maturity' | 'boldness' | 'sweetness' | 'era'

export interface StubStyle {
  id: string
  name: { en: string; zh: string }
  category: string
  era?: string[]
  regions?: string[]
  uses?: string[]
  complexity?: number
  temperament: Record<Axis, number>
}

export type Names = Record<string, string>

export interface StubCategory {
  id: string
  name: Names
  children?: StubCategory[]
}

export const STYLES = stylesJson as unknown as StubStyle[]
export const STYLE_BY_ID = new Map(STYLES.map((s) => [s.id, s]))
export const TAXONOMY = taxonomyJson as unknown as {
  categories: StubCategory[]
  eras: { id: string; name: Names }[]
  uses: { id: string; name: Names }[]
}
export const AXES = (
  temperamentJson as unknown as {
    axes: { id: Axis; poles: { value: number; en: string; zh: string }[] }[]
  }
).axes
/** style id → item → option ids, best fit first */
export const DEFAULTS = defaultsJson as unknown as Record<string, Record<StyleItem, string[]>>
export const PERSON = new Set(personStyles as string[])

/** a name in `locale`, else English */
export const nameIn = (names: Names, locale: string) =>
  names[locale] ?? names[locale.split('-')[0]!] ?? names.en ?? Object.values(names)[0] ?? ''
