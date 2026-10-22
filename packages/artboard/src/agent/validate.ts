// SPDX-License-Identifier: Apache-2.0
import manifest from '@gladoffice/fonts/hosted/manifest.json'
import { SHAPES } from '../data/shapes'
import type { ArtboardDocument } from '../types'
import {
  SYSTEM_FONTS,
  validateDocument,
  type ValidationCatalog,
} from '../../../templates/scripts/validate-rules.mjs'

/**
 * The template validator CI runs (packages/templates/scripts/validate-rules.mjs) with
 * the catalog the editor itself has: the GladOffice fonts and its shape library.
 * Template assets do not exist in a document, so an `asset:` image is reported.
 */

const families = (
  manifest as unknown as {
    families: Record<string, { subsets: string[]; axes?: Record<string, [number, number]> }>
  }
).families
let catalog: ValidationCatalog | undefined

export function designCatalog(): ValidationCatalog {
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

/** Self-hosted font families, most popular first (the fonts a design may use). */
export function fontFamilies(): string[] {
  return Object.entries(manifest.families as Record<string, { popularity?: number }>)
    .sort(([, a], [, b]) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .map(([name]) => name)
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
  return { errors, warnings: warnings.map(({ message }) => message) }
}
