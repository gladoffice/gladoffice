// SPDX-License-Identifier: Apache-2.0
/**
 * The renderer-free part of a frame sequence (docs/spec/scene3d.md, Phase 2: video export):
 * which frames, at which exact clip times (frame n is `n / fps`, never a running sum), with
 * which timestamps; and the loop that seeks the player, has the renderer draw and capture,
 * reports progress and stops on cancel. Runs in Node with a fake renderer.
 */
import { RenderError } from './options'

/** the highest frame rate a sequence takes */
export const MAX_FPS = 120

export interface FrameRange {
  /** seconds of the clip */
  start: number
  end: number
}

export interface FrameSchedule {
  fps: number
  count: number
  /** the clip time of each frame, seconds */
  times: number[]
  /** each frame's timestamp from the first frame, microseconds */
  timestamps: number[]
  /** each frame's duration, microseconds; they add up to the sequence's length */
  durations: number[]
}

/** what the loop needs of `./anim`'s Player */
export interface FramePlayer {
  readonly duration: number
  readonly time: number
  seek(time: number): void
}

/**
 * Draws the posed scene and captures it in one go (the canvas is read in the same task as
 * the draw); a capture may resolve later, its picture is already taken.
 */
export interface FrameRenderer<F> {
  frame(timestamp: number, duration: number): F | Promise<F>
  dispose(): void
}

export interface RenderedFrame<F> {
  frame: F
  /** 0 for the first frame of the sequence */
  index: number
  /** the clip time it shows, seconds */
  time: number
  /** microseconds */
  timestamp: number
  duration: number
}

export interface PlayOptions {
  signal?: AbortSignal
  onProgress?(done: number, total: number): void
}

const micro = (frames: number, fps: number) => Math.round((frames * 1_000_000) / fps)

/**
 * The frames of `range` (the whole clip by default) of a clip `duration` seconds long at
 * `fps`: from the frame nearest the start to the one before the frame nearest the end, at
 * least one. A range past the clip is cut to it; a frame rate outside 1 to 120, an empty
 * clip or a range that ends before it starts is a RenderError `'range'`.
 */
export function frameSchedule(duration: number, fps: number, range?: FrameRange): FrameSchedule {
  if (!Number.isFinite(fps) || fps < 1 || fps > MAX_FPS)
    throw new RenderError('range', `The frame rate must be from 1 to ${MAX_FPS}`)
  if (!Number.isFinite(duration) || duration <= 0)
    throw new RenderError('range', 'There is no animation to render')
  const start = Math.min(duration, Math.max(0, range?.start ?? 0))
  const end = Math.min(duration, Math.max(0, range?.end ?? duration))
  if (!(end > start)) throw new RenderError('range', 'The range must end after it starts')
  const first = Math.round(start * fps)
  const count = Math.max(1, Math.round(end * fps) - first)
  const times = Array.from({ length: count }, (_, i) => (first + i) / fps)
  const timestamps = Array.from({ length: count }, (_, i) => micro(i, fps))
  const durations = timestamps.map((t, i) => micro(i + 1, fps) - t)
  return { fps, count, times, timestamps, durations }
}

const aborted = (signal: AbortSignal) =>
  signal.reason instanceof Error && signal.reason.name === 'AbortError'
    ? signal.reason
    : new DOMException('The export was cancelled', 'AbortError')

/**
 * Yields the frames of `schedule`: for each, `player.seek(time)`, then the renderer's frame.
 * Cancelled through `signal` between frames (rejects with an `AbortError`). The renderer is
 * disposed and the player put back at its time when the loop ends, however it ends.
 */
export async function* playFrames<F>(
  renderer: FrameRenderer<F>,
  player: FramePlayer,
  schedule: FrameSchedule,
  options: PlayOptions = {},
): AsyncGenerator<RenderedFrame<F>> {
  const before = player.time
  try {
    for (let i = 0; i < schedule.count; i++) {
      if (options.signal?.aborted) throw aborted(options.signal)
      const time = schedule.times[i]!
      player.seek(time)
      const timestamp = schedule.timestamps[i]!
      const duration = schedule.durations[i]!
      const frame = await renderer.frame(timestamp, duration)
      options.onProgress?.(i + 1, schedule.count)
      yield { frame, index: i, time, timestamp, duration }
    }
  } finally {
    renderer.dispose()
    player.seek(before)
  }
}
