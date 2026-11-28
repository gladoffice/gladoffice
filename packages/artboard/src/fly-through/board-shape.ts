// SPDX-License-Identifier: Apache-2.0
// A board's card shape (docs/spec/fly-through.md, 10.1, Board shapes), shared by the canvas
// and the space: the shape a board draws, its own name over the fly-through's default.

export type DrawnShape = 'rounded' | 'rect' | 'circle' | 'none'

/**
 * The shape a board draws: its own (an unknown name draws rounded), else `none` when the
 * fly-through hides cards by default (a canvas's `card: null`, a space), else rounded
 */
export function boardShape(own: string | undefined, noCard = false): DrawnShape {
  if (own === undefined) return noCard ? 'none' : 'rounded'
  return own === 'rect' || own === 'circle' || own === 'none' ? own : 'rounded'
}

/** a card's box for a board of frame size `w × h` (a circle passes through its corners) */
export function shapeBox(shape: DrawnShape, w: number, h: number) {
  if (shape !== 'circle') return { width: w, height: h }
  const side = Math.hypot(w, h)
  return { width: side, height: side }
}
