// SPDX-License-Identifier: Apache-2.0
/** The design items and the document's record of them (docs/spec/stylepick.md 5.9). */
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import version from '../../data/items/version.json'

export const DESIGN_ITEMS = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'icons',
  'charts',
  'photos',
  'motion',
] as const
export type DesignItem = (typeof DESIGN_ITEMS)[number]

/** The document's record: one option id per item the user chose. */
export interface DesignRecord {
  items: Partial<Record<DesignItem, string>>
  version: number
  photoColour?: true
}

/** The record; none yet is an empty one. (`.glad` load turns an older whole style into it.) */
export const designOf = (doc: ArtboardDocument): DesignRecord =>
  doc.design ?? { items: {}, version: version.version }
