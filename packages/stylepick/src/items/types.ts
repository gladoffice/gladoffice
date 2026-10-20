// SPDX-License-Identifier: Apache-2.0
/** The item libraries (docs/spec/stylepick.md section 4). */

export const ITEMS = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'layout',
  'motion',
  'texture',
  'ornaments',
  'icons',
  'charts',
  'photos',
] as const
export type Item = (typeof ITEMS)[number]

/** Every item that colours something names one of these roles; the colour item gives their values. */
export const COLOUR_ROLES = [
  'ground',
  'surface',
  'text',
  'muted',
  'primary',
  'accent',
  'accent2',
  'line',
] as const
export type ColourRole = (typeof COLOUR_ROLES)[number]

export interface ItemOption<V> {
  id: string
  /** Interface languages; zh-TW is generated. */
  name: Record<string, string>
  /**
   * Temperament scores −2…2, level-1 or level-2 category ids the option suits, and those it
   * should stay away from (a flower mask on a photograph).
   */
  suits: { temperament?: Partial<Record<string, number>>; categories?: string[]; avoid?: string[] }
  values: V
}
