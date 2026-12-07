// SPDX-License-Identifier: Apache-2.0
// Types for picture-colours.mjs.

/** One of the libraries' twelve colour names (IMAGES.md §12, `colours`). */
export type ColourName =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'brown'
  | 'black'
  | 'white'
  | 'grey'

export const COLOUR_NAMES: readonly ColourName[]
export function isColourName(id: unknown): id is ColourName
export function hasColour(bits: number | undefined, name: string): boolean
export function colourBits(names: readonly string[]): number
