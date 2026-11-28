// SPDX-License-Identifier: Apache-2.0
// A slide's element moved onto a canvas's plane where it stands on its board
// (docs/spec/fly-through.md, 10.8): from the slide's px to plane units, turned and scaled
// by the board.
import type { CanvasElement } from '../../../types'
import { UNIT_FRAME } from '../../../fly-through/canvas/camera'

/**
 * `el` of a slide of `frame`'s size, on the plane: its centre by the board's place, turn and
 * scale; its size by the board's scale; its turn plus the board's
 */
export function onPlane(
  el: CanvasElement,
  board: { x: number; y: number; rotation: number; scale: number },
  frame: { width: number; height: number },
): CanvasElement {
  const k = (UNIT_FRAME / frame.height) * board.scale
  const dx = (el.x + el.width / 2 - frame.width / 2) * k
  const dy = (el.y + el.height / 2 - frame.height / 2) * k
  const a = (board.rotation * Math.PI) / 180
  const cx = board.x + dx * Math.cos(a) - dy * Math.sin(a)
  const cy = board.y + dx * Math.sin(a) + dy * Math.cos(a)
  const width = el.width * k
  const height = el.height * k
  const turned = (((((el.rotation ?? 0) + board.rotation + 180) % 360) + 360) % 360) - 180
  // a text keeps its look on a scaled board (its runs' own sizes stay as they are)
  const font = el.type === 'text' ? { fontSize: el.fontSize * k } : {}
  return {
    ...el,
    ...font,
    x: cx - width / 2,
    y: cy - height / 2,
    width,
    height,
    rotation: turned,
  } as CanvasElement
}
