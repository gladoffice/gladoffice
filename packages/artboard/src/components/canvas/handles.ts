// SPDX-License-Identifier: Apache-2.0
// The handles of an element's frame, on the page and in a fixed camera's scene: which it has, where
// they sit and how one resizes or turns it.
import type { CanvasElement } from '../../types'
import { normalizeDeg } from '../../utils/geometry'
import { TEXT_HANDLES, type HandleId } from './textResize'

export const HANDLE = 11 // screen px

export function handlesFor(el: CanvasElement, nested: boolean): HandleId[] {
  if (nested) return []
  switch (el.type) {
    case 'text':
      return TEXT_HANDLES
    case 'line':
      // a connector is edited by its ends
      return el.connector ? [] : ['e', 'w']
    case 'group':
      return ['nw', 'ne', 'se', 'sw']
    default:
      return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  }
}

/** kinds whose corners keep their proportions unless Shift frees them (PowerPoint) */
const KEEPS_ASPECT = new Set<CanvasElement['type']>(['image', 'media', 'text', 'group'])

/** corners: shapes resize freely and Shift keeps proportions, pictures, videos, text
 *  boxes and groups the other way round; edges keep them with Shift (never a text's) */
export function keepAspectFor(el: CanvasElement, handle: HandleId, shift: boolean): boolean {
  if (handle.length === 2) return KEEPS_ASPECT.has(el.type) !== shift
  return el.type !== 'text' && shift
}

const cursorFor: Record<HandleId, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
}

/** where a handle sits on the frame: corners are dots, edges are bars */
export function handleStyle(h: HandleId): string {
  const s: string[] = [`cursor:${cursorFor[h]}`, 'position:absolute']
  if (h === 'n' || h === 's') {
    s.push(
      'left:50%',
      `margin-left:${-HANDLE * 1.1}px`,
      `width:${HANDLE * 2.2}px`,
      `height:${HANDLE * 0.7}px`,
      `${h === 'n' ? 'top' : 'bottom'}:${-HANDLE * 0.35}px`,
    )
  } else if (h === 'e' || h === 'w') {
    s.push(
      'top:50%',
      `margin-top:${-HANDLE * 1.1}px`,
      `height:${HANDLE * 2.2}px`,
      `width:${HANDLE * 0.7}px`,
      `${h === 'w' ? 'left' : 'right'}:${-HANDLE * 0.35}px`,
    )
  } else {
    s.push(
      `${h[0] === 'n' ? 'top' : 'bottom'}:${-HANDLE / 2}px`,
      `${h[1] === 'w' ? 'left' : 'right'}:${-HANDLE / 2}px`,
      `width:${HANDLE}px`,
      `height:${HANDLE}px`,
    )
  }
  return s.join(';')
}

/** a turn being dragged: Shift goes in 15° steps, else it settles on one within 3° */
export function settledTurn(deg: number, shift: boolean): number {
  const next = normalizeDeg(deg)
  const snapped = Math.round(next / 15) * 15
  return shift || Math.abs(next - snapped) < 3 ? normalizeDeg(snapped) : next
}
