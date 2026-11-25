// SPDX-License-Identifier: Apache-2.0
// One camera move from stop to stop (docs/spec/slides-stage.md, 2.4): a frame loop that
// eases the driver, draws the layer and hands the host the planes to lay out.
import type { PlaneShot, StageKindModule, StageLayer } from './kind'
import { moveDuration, moveT } from './driver'
import type { Track } from './track'

export interface StageMove {
  track: Track
  kind: StageKindModule
  layer: StageLayer
  from: number
  to: number
  reduced: boolean
  /** lay out the stops' contents for this frame (the host renders each shot's page) */
  onPlanes(shots: PlaneShot[], t: number): void
  /** stops the move where it is; the promise then resolves */
  signal?: AbortSignal
  /** the clock and the frame scheduler; default performance.now and requestAnimationFrame */
  now?: () => number
  frame?: (step: () => void) => void
}

/** play the move; resolves when it has drawn `to` (or was aborted) */
export function playStageMove(move: StageMove): Promise<void> {
  const now = move.now ?? (() => performance.now())
  const frame = move.frame ?? ((step) => void requestAnimationFrame(step))
  const { track, kind, layer, from, to } = move
  const opts = { reduced: move.reduced }
  const duration = moveDuration(track, from, to, opts)
  const start = now()
  return new Promise((resolve) => {
    const step = () => {
      const elapsed = now() - start
      const done = elapsed >= duration || move.signal?.aborted === true
      const t = done && !move.signal?.aborted ? to : moveT(track, from, to, elapsed, opts)
      layer.draw(t, !done)
      move.onPlanes(kind.planes(track, t), t)
      if (done) resolve()
      else frame(step)
    }
    step()
  })
}
