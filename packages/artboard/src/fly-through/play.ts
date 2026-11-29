// SPDX-License-Identifier: Apache-2.0
// One camera move from stop to stop (docs/spec/fly-through.md, 2.4): a frame loop that
// eases the driver, draws the layer and hands the host the planes to lay out.
import type { PlaneShot, FlyThroughKindModule, FlyThroughLayer } from './kind'
import { jumpWay, moveDuration, moveT } from './driver'
import { jumpTrack, type Track } from './track'

export interface FlyThroughMove {
  track: Track
  kind: FlyThroughKindModule
  layer: FlyThroughLayer
  from: number
  to: number
  reduced: boolean
  /** ms of playback, when the host fits the world move to a video scene */
  duration?: number
  /**
   * lay out the stops' contents for this frame (the host renders each shot's page); `view`:
   * the track the planes were read on (a direct jump's jump view, 11.1; zoom reveal reads it)
   */
  onPlanes(shots: PlaneShot[], t: number, view: Track): void
  /** stops the move where it is; the promise then resolves */
  signal?: AbortSignal
  /** the clock and the frame scheduler; default performance.now and requestAnimationFrame */
  now?: () => number
  frame?: (step: () => void) => void
}

/** play the move; resolves when it has drawn `to` (or was aborted) */
export function playFlyThroughMove(move: FlyThroughMove): Promise<void> {
  const now = move.now ?? (() => performance.now())
  const frame = move.frame ?? ((step) => void requestAnimationFrame(step))
  const { track, kind, layer, from, to } = move
  const opts = { reduced: move.reduced }
  const full = moveDuration(track, from, to, opts)
  const duration = full ? (move.duration ?? full) : 0
  // a direct kind plays a jump of several stops on the jump view (docs/spec/fly-through.md, 11.1)
  const jump =
    Math.abs(to - from) > 1 && jumpWay(track.timing ?? track.kind) === 'direct'
      ? jumpTrack(track, from, to)
      : undefined
  const start = now()
  return new Promise((resolve) => {
    const step = () => {
      const elapsed = now() - start
      const done = elapsed >= duration || move.signal?.aborted === true
      const onTrack = duration === full ? elapsed : (elapsed / duration) * full
      const t = done && !move.signal?.aborted ? to : moveT(track, from, to, onTrack, opts)
      if (jump && !done) layer.draw(t, true, jump)
      else layer.draw(t, !done)
      const view = !done && jump ? jump : track
      move.onPlanes(kind.planes(view, t), t, kind.planeTrack?.(view) ?? view)
      if (done) resolve()
      else frame(step)
    }
    step()
  })
}
