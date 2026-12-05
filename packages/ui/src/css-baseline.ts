// SPDX-License-Identifier: Apache-2.0
// Where CSS sets a line's baseline, so a text drawn by other means (a canvas, an SVG) and the
// HTML box that edits it line up (docs/spec/image-editor.md, Tools › Text: the box and the
// drawn text line up; docs/spec/svg-editor.md, Text: the editing box draws the text where the
// drawing shows it).

/** a font's ascent and descent above and below the baseline, in px */
export interface FontExtents {
  ascent: number
  descent: number
}

/**
 * The font extents of a canvas's current font (`size` px), as CSS uses them for an inline
 * box's content area; 0.8 and 0.2 em where the canvas cannot tell.
 */
export function fontExtents(c: CanvasRenderingContext2D, size: number): FontExtents {
  const m = c.measureText('') as Partial<TextMetrics> | undefined
  return {
    ascent: m?.fontBoundingBoxAscent ?? size * 0.8,
    descent: m?.fontBoundingBoxDescent ?? size * 0.2,
  }
}

/**
 * How far below its line box's top CSS sets the baseline of a line of `lineHeight` px in a
 * font of these extents: half the leading plus the ascent.
 */
export const baselineInLine = (lineHeight: number, { ascent, descent }: FontExtents): number =>
  (lineHeight - (ascent + descent)) / 2 + ascent
