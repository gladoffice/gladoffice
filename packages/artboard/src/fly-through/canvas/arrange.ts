// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement, Page } from '../../types'
import type { CanvasForegroundFields } from '../../types-fly-through'
import { alignElements, distributeElements, type AlignOp } from '../../utils/arrange'
import { aabbOf, rectCenter, unionRects, type Rect } from '../../utils/geometry'
import type { Track } from '../track'
import { canvasBoards, UNIT_FRAME, unitPx, type Board } from './camera'

type Mode = 'align' | 'distribute' | 'circle'
type Options = { align?: AlignOp; axis?: 'h' | 'v'; center?: string }
type Selection = { id: string; board: Board; box: Rect }[]
type Centres = Map<string, { x: number; y: number }>

function circleCentres(selection: Selection, center?: string): Centres {
  const largest = selection.reduce((a, b) => (a.board.scale >= b.board.scale ? a : b))
  const hub =
    selection.find(({ id }) => id === center) ??
    (selection.every((item) => item === largest || largest.board.scale >= 1.5 * item.board.scale)
      ? largest
      : undefined)
  const bounds = unionRects(selection.map(({ box }) => box))
  const diagonal = ({ width, height }: Rect) => Math.hypot(width, height)
  const centre = hub?.board ?? rectCenter(bounds)
  const orbit = selection.filter((item) => item !== hub)
  const diagonals = orbit.map(({ box }) => diagonal(box))
  let radius = diagonal(bounds) / 2
  if (hub) radius = Math.max(radius, 0.55 * (diagonal(hub.box) + Math.max(...diagonals)))
  if (orbit.length > 1) {
    // At unit radius the chord between adjacent boards is 2 sin(half the angle).
    const chord = 2 * Math.sin(Math.PI / orbit.length)
    diagonals.forEach((d, i) => {
      const neighbour = diagonals[(i + 1) % orbit.length]!
      radius = Math.max(radius, (1.1 * Math.max(d, neighbour)) / chord)
    })
  }
  return new Map(
    orbit.map(({ id }, i) => {
      const angle = (2 * Math.PI * i) / orbit.length
      return [
        id,
        { x: centre.x + radius * Math.sin(angle), y: centre.y - radius * Math.cos(angle) },
      ]
    }),
  )
}

function alignedCentres(
  selection: Selection,
  track: Track,
  mode: 'align' | 'distribute',
  { align, axis }: Options,
): Centres {
  // The element arrangers only read IDs and geometry. The boxes already include rotation.
  const elements = selection.map(({ id, box }) => ({ id, ...box, rotation: 0 }))
  const page: Page = { id: '', background: 'transparent', elements: elements as CanvasElement[] }
  const ids = elements.map(({ id }) => id)
  if (mode === 'align' && align) alignElements(track, page, ids, align, 'selection')
  if (mode === 'distribute' && axis) distributeElements(page, ids, axis)
  return new Map(
    elements.map(({ id, x, y }, i) => {
      const { board, box } = selection[i]!
      return [id, { x: board.x + (x - box.x), y: board.y + (y - box.y) }]
    }),
  )
}

/** Arrange the selected board frames on the plane (docs/spec/fly-through.md, 10.8). */
export function arrangeBoards(
  flyThrough: CanvasForegroundFields,
  track: Track,
  stops: string[],
  mode: Mode,
  opts: Options,
): boolean {
  const ids = new Set(stops)
  const boardWidth = track.width / unitPx(track)
  const places = canvasBoards(flyThrough, track)
  const selection: Selection = track.stops.flatMap(({ id }, i) => {
    if (!ids.has(id)) return []
    const board = places[i]!
    const width = boardWidth * board.scale
    const height = UNIT_FRAME * board.scale
    const box = aabbOf({
      x: board.x - width / 2,
      y: board.y - height / 2,
      width,
      height,
      rotation: board.rotation,
    })
    return [{ id, board, box }]
  })
  if (selection.length < 2) return false
  const centres =
    mode === 'circle'
      ? circleCentres(selection, opts.center)
      : alignedCentres(selection, track, mode, opts)

  const boards = { ...flyThrough.boards }
  let changed = false
  let previousMoved = false
  track.stops.forEach(({ id }, i) => {
    const place = places[i]!
    const { x, y } = centres.get(id) ?? place
    const moved = x !== place.x || y !== place.y
    const own = flyThrough.boards?.[id]
    // An implicit board follows its predecessor. Anchor it if that would move it too.
    if (moved || (previousMoved && !own)) {
      boards[id] = { ...place, ...own, x, y }
      changed = true
    }
    previousMoved = moved
  })
  if (changed) flyThrough.boards = boards
  return changed
}
