// SPDX-License-Identifier: Apache-2.0
/**
 * Insert › Shapes, drawn (docs/spec/parity/slides-replacement.md, row 84): a shape picked
 * in a presentation is armed, then dragged out on the slide, as in PowerPoint. Shift keeps
 * its width and height equal; a click without a drag places it at the default size with
 * its top left corner at the click.
 */

export interface Point {
  x: number
  y: number
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The box dragged from `start` to `end` (page px); `square` makes the sides equal. */
export function drawnBox(start: Point, end: Point, square: boolean): Box {
  let dx = end.x - start.x
  let dy = end.y - start.y
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    dx = Math.sign(dx || 1) * side
    dy = Math.sign(dy || 1) * side
  }
  return {
    x: Math.round(Math.min(start.x, start.x + dx)),
    y: Math.round(Math.min(start.y, start.y + dy)),
    width: Math.max(1, Math.round(Math.abs(dx))),
    height: Math.max(1, Math.round(Math.abs(dy))),
  }
}

/** The box a click places: the default size, its top left at the click. */
export function clickedBox(at: Point, size: number): Box {
  return { x: Math.round(at.x), y: Math.round(at.y), width: size, height: size }
}

/** Shapes are armed (not inserted at once) for presentations on a mouse or trackpad. */
export function armsShapes(deck: boolean): boolean {
  return deck && typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches
}
