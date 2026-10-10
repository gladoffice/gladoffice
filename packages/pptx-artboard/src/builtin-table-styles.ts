// SPDX-License-Identifier: Apache-2.0
import { BUILTIN_TABLE_STYLE_DATA } from './builtin-table-styles.generated'

/** An unresolved DrawingML preset; its scheme colors belong to the importing deck. */
export interface BuiltinTableStyle {
  readonly id: string
  readonly name: string
  readonly xml: string
}

/** Microsoft's 74 published presets, in catalog order. No runtime I/O or XML parsing. */
export const BUILTIN_TABLE_STYLES: readonly BuiltinTableStyle[] = Object.freeze(
  BUILTIN_TABLE_STYLE_DATA.map((style) => Object.freeze({ ...style })),
)

const stylesById = new Map(BUILTIN_TABLE_STYLES.map((style) => [style.id, style]))
const normalizeId = (id: string) => id.trim().toUpperCase()
const DEFAULT_STYLE_ID = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}'

/** A complete a:tblStyle fragment, or undefined for custom and unknown IDs. */
export function getBuiltinTableStyleXml(styleId: string): string | undefined {
  return stylesById.get(normalizeId(styleId))?.xml
}

/**
 * Wrap all presets, or a unique ordered subset, for an existing DrawingML parser.
 * The standard PowerPoint default stays valid even in an empty/subset list because
 * it references a built-in style. Unknown IDs never receive an invented definition.
 */
export function builtinTableStyleListXml(styleIds?: readonly string[]): string {
  const selected = styleIds
    ? [...new Set(styleIds.map(normalizeId))].flatMap((id) => {
        const entry = stylesById.get(id)
        return entry ? [entry] : []
      })
    : BUILTIN_TABLE_STYLES
  return (
    `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="${DEFAULT_STYLE_ID}">` +
    selected.map((entry) => entry.xml).join('') +
    '</a:tblStyleLst>'
  )
}
