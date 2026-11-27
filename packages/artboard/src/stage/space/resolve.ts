// SPDX-License-Identifier: Apache-2.0
/**
 * A space's boards and views with their defaults filled in (docs/spec/slides-stage.md, 9.2):
 * a stop without a board stands 3000 units ahead of the previous board, turned as it is; a
 * stop without a view frames its board. Pure and Node-safe.
 */
import type { StageStop } from '../../types-stage'
import type { SpacePose, SpaceView, Vec3 } from '../../types-stage-space'
import { REST_DISTANCE, ROAD_FOV } from '../road/camera'
import { placeMatrix } from '../view'

/** a stop without a board stands this far ahead of the previous one (the road's gap) */
export const BOARD_GAP = 3000
export const SPACE_FOV = ROAD_FOV

export interface ResolvedStop {
  board: Required<SpacePose>
  view: Required<SpaceView>
  /** the board's up in the world */
  up: Vec3
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
/** a direction (no move) through a matrix's turn */
const turnOf = (m: number[], [x, y, z]: Vec3): Vec3 => [
  m[0]! * x + m[4]! * y + m[8]! * z,
  m[1]! * x + m[5]! * y + m[9]! * z,
  m[2]! * x + m[6]! * y + m[10]! * z,
]
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** each stop's board and view, in the stops' order */
export function resolveSpace(stops: readonly StageStop[]): ResolvedStop[] {
  const out: ResolvedStop[] = []
  let prev: Required<SpacePose> | null = null
  for (const stop of stops) {
    let board: Required<SpacePose>
    if (stop.board) {
      board = {
        at: stop.board.at,
        turn: stop.board.turn ?? [0, 0, 0],
        scale: stop.board.scale ?? 1,
      }
    } else if (prev) {
      const forward = unit(turnOf(placeMatrix({ at: [0, 0, 0], turn: prev.turn }), [0, 0, -1]))
      board = { ...prev, at: add(prev.at, forward, BOARD_GAP) }
    } else board = { at: [0, 0, 0], turn: [0, 0, 0], scale: 1 }
    const m = placeMatrix({ at: [0, 0, 0], turn: board.turn })
    const normal = unit(turnOf(m, [0, 0, 1]))
    const up = unit(turnOf(m, [0, 1, 0]))
    const view: Required<SpaceView> = stop.view
      ? { fov: SPACE_FOV, roll: 0, ...stop.view }
      : {
          eye: add(board.at, normal, REST_DISTANCE * board.scale),
          target: board.at,
          fov: SPACE_FOV,
          roll: 0,
        }
    out.push({ board, view, up })
    prev = board
  }
  return out
}
