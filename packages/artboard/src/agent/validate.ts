// SPDX-License-Identifier: Apache-2.0
import manifest from '@gladoffice/fonts/hosted/manifest.json'
import { strayField } from '../export/glad-strict'
import { SHAPES } from '../data/shapes'
import type { ArtboardDocument } from '../types'
import {
  SYSTEM_FONTS,
  validateDocument,
  type ValidationCatalog,
} from '../template-rules/validate-rules.mjs'

/**
 * The template validator CI runs (template-rules/validate-rules.mjs) with
 * the catalog the editor itself has: the GladOffice fonts and its shape library.
 * Template assets do not exist in a document, so an `asset:` image is reported.
 */

const families = (
  manifest as unknown as {
    families: Record<string, { subsets: string[]; axes?: Record<string, [number, number]> }>
  }
).families
let catalog: ValidationCatalog | undefined

function designCatalog(): ValidationCatalog {
  catalog ??= {
    FONTS: new Set([...Object.keys(families), ...SYSTEM_FONTS]),
    FONT_SCRIPTS: new Map(Object.entries(families).map(([f, m]) => [f, new Set(m.subsets)])),
    FONT_AXES: new Map(Object.entries(families).map(([f, m]) => [f, m.axes ?? {}])),
    SHAPE_IDS: new Set(SHAPES.map((s) => s.id)),
    CATEGORIES: new Set(),
    ASSETS: { root: '', manifest: {}, files: new Map() },
  }
  return catalog
}

/** Self-hosted font families but the math font, most popular first (the fonts a design may use). */
export function fontFamilies(): string[] {
  return Object.entries(
    manifest.families as Record<string, { popularity?: number; math?: boolean }>,
  )
    .filter(([, family]) => !family.math)
    .sort(([, a], [, b]) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .map(([name]) => name)
}

const SCRIPT_GROUPS: [string, string[]][] = [
  ['Chinese', ['chinese-simplified', 'chinese-traditional']],
  ['Japanese', ['japanese']],
  ['Korean', ['korean']],
  ['Arabic', ['arabic']],
  ['Hebrew', ['hebrew']],
  ['Thai', ['thai']],
  ['Devanagari', ['devanagari']],
  ['Cyrillic', ['cyrillic']],
  ['Greek', ['greek']],
]

/**
 * `guide fonts` (docs/spec/agent-editors.md, Fonts): the self-hosted families by the
 * scripts they draw, Latin ones by category, most used first.
 */
export function fontGuide(): string {
  const all = fontFamilies()
  const meta = manifest.families as Record<string, { subsets: string[]; category?: string }>
  const lines = [
    'Self-hosted font families (fontFamily takes these names), most used first. Every family draws Latin; text in a script its family lacks draws in a fallback, so give such text a family of its script.',
  ]
  for (const [name, tags] of SCRIPT_GROUPS) {
    const list = all.filter((f) => meta[f]!.subsets.some((t) => tags.includes(t)))
    if (list.length) lines.push(`${name}: ${list.join(', ')}`)
  }
  const categories = [...new Set(all.map((f) => meta[f]!.category ?? 'other'))]
  for (const category of categories)
    lines.push(
      `Latin, ${category}: ${all.filter((f) => (meta[f]!.category ?? 'other') === category).join(', ')}`,
    )
  return lines.join('\n')
}

export interface DesignVerdict {
  /** schema errors: the document is not valid */
  errors: string[]
  /** layout estimates and fonts that are not GladOffice fonts: worth a look, not invalid */
  warnings: string[]
}

/** The validator's verdict, split as `gladoffice design check` splits it. */
export function checkDesign(doc: ArtboardDocument): DesignVerdict {
  const { errors, warnings } = validateDocument(doc, designCatalog())
  // a field a .glad may not have: the file would not open (design.md, Strict fields)
  const field = strayField(doc as unknown as Record<string, unknown>)
  if (field) errors.push(`unknown field ${field}; another tool's data belongs in "extensions"`)
  return { errors, warnings: warnings.map(({ message }) => message) }
}
