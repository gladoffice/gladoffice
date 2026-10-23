// SPDX-License-Identifier: Apache-2.0

/** the canvas cursor: panning, Format Painter, an armed shape or pen, else the default */
export function viewportCursor(s: {
  panning: boolean
  spaceDown: boolean
  painter: unknown
  drawShape: unknown
  pen: unknown
}): string | undefined {
  if (s.panning) return 'grabbing'
  if (s.spaceDown) return 'grab'
  if (s.painter) return 'copy'
  if (s.drawShape || s.pen) return 'crosshair'
  return undefined
}
