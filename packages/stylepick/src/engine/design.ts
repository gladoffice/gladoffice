// SPDX-License-Identifier: Apache-2.0
/** The design items and the document's record of them (docs/spec/stylepick.md 5.9). */
import type { ArtboardDocument, InteractionStates } from '@gladoffice/artboard/model'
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

/** An option the static data does not have, carried with its values (an imported DESIGN.md). */
export interface ImportedItem {
  id: string
  values: unknown
}

/** The document's record: one option id per item the user chose. */
export interface DesignRecord {
  items: Partial<Record<DesignItem, string>>
  version: number
  photoColour?: true
  /** the options imported from a DESIGN.md, with their values (stylepick.md 8.1) */
  imported?: Partial<Record<'colour' | 'fonts' | 'shapes', ImportedItem>>
  /** hover and press in the motion's and the shapes' numbers (stylepick.md 5.8.8) */
  states?: InteractionStates
}

/** The record; none yet is an empty one. (`.glad` load turns an older whole style into it.) */
export const designOf = (doc: ArtboardDocument): DesignRecord =>
  doc.design ?? { items: {}, version: version.version }
