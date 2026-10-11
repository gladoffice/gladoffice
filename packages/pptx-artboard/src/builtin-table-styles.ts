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

/** A complete a:tblStyle fragment, or undefined for custom and unknown IDs. */
export function getBuiltinTableStyleXml(styleId: string): string | undefined {
  return stylesById.get(normalizeId(styleId))?.xml
}
