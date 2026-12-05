// SPDX-License-Identifier: Apache-2.0
/**
 * An element's marks the reader keeps (docs/format/README.md, Names from a growing list):
 * what it is for (a role, and a band only on a section), a visual style's decoration kind
 * (never with a role) and ornament kind (only on an ornament), and a composed pixel map's
 * library ids (svg-asset-library.md, 15), and a plate's template corners (stylepick.md 5.8.5).
 * A name this version does not know is kept; a value that is no name is dropped.
 */
import { isCatalogName } from '@gladoffice/platform/catalog-name'

type Marks = {
  role?: unknown
  section?: unknown
  deco?: unknown
  ornamentKind?: unknown
  assetIds?: unknown
  plateCorners?: unknown
}

export function sanitizeMarks(el: Marks): void {
  if (el.role !== undefined && !isCatalogName(el.role)) delete el.role
  if (el.section !== undefined && !(el.role === 'section' && isCatalogName(el.section)))
    delete el.section
  if (el.deco !== undefined && (!isCatalogName(el.deco) || el.role !== undefined)) delete el.deco
  if (el.ornamentKind !== undefined && !(el.deco === 'ornament' && isCatalogName(el.ornamentKind)))
    delete el.ornamentKind
  const ids = el.assetIds
  if (ids !== undefined && !(Array.isArray(ids) && ids.every((id) => typeof id === 'string')))
    delete el.assetIds
  if (el.plateCorners !== undefined && !isPlateCorners(el.plateCorners)) delete el.plateCorners
}

/** the corners a button's or badge's plate can keep (stylepick.md 5.8.5) */
export const PLATE_SHAPES = ['rect', 'rounded-rect', 'pill'] as const

/** a plate's template corners: one of `PLATE_SHAPES`, and an `adj` 0–50000 or none */
function isPlateCorners(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const { shapeId, adj, ...rest } = v as Record<string, unknown>
  return (
    Object.keys(rest).length === 0 &&
    (PLATE_SHAPES as readonly unknown[]).includes(shapeId) &&
    (adj === undefined || (typeof adj === 'number' && adj >= 0 && adj <= 50000))
  )
}
