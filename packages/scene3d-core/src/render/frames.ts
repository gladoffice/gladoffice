// SPDX-License-Identifier: Apache-2.0
/**
 * The frames of a video (docs/spec/scene3d.md, Phase 2: video export): one stage kept open
 * for the whole sequence (`./stage`, the picture's renderer and look), each frame drawn at
 * `player.seek(n / fps)` and captured as a `VideoFrame` (or an `ImageBitmap` where there is
 * no WebCodecs) in the same task as the draw. Loaded only by the video export.
 */
import { checkRenderOptions } from './options'
import {
  frameSchedule,
  playFrames,
  type FramePlayer,
  type FrameRange,
  type FrameRenderer,
  type PlayOptions,
  type RenderedFrame,
} from './schedule'
import { openStage, sceneSphere, type RenderSource } from './stage'

export interface FrameOptions extends PlayOptions {
  width: number
  height: number
  fps: number
  /** a part of the clip; the whole clip by default */
  range?: FrameRange
  /** multisampling, as for a picture (default 4) */
  samples?: number
  /** a soft shadow on an invisible ground plane */
  ground?: boolean
}

export type CapturedFrame = VideoFrame | ImageBitmap

/**
 * The frames of `player`'s animation of `source`, in order. A RenderError rejects the first
 * step: `'size'`, `'samples'`, `'range'` or `'webgl'`. The caller closes each frame once it
 * has used it; cancel with `options.signal`.
 */
export async function* renderFrames(
  source: RenderSource,
  player: FramePlayer,
  options: FrameOptions,
): AsyncGenerator<RenderedFrame<CapturedFrame>> {
  const { width, height } = options
  const checked = checkRenderOptions({
    width,
    height,
    format: 'png',
    ...(options.samples !== undefined ? { samples: options.samples } : {}),
  })
  const schedule = frameSchedule(player.duration, options.fps, options.range)
  options.signal?.throwIfAborted()
  const stage = openStage({
    width,
    height,
    samples: checked.samples,
    transparent: false,
    ground: options.ground ?? false,
  })
  // a scene without a camera is framed once, at the first frame, so the view stays still
  let framing: ReturnType<typeof sceneSphere> | undefined
  const renderer: FrameRenderer<CapturedFrame> = {
    frame(timestamp, duration) {
      if (!source.camera) framing ??= sceneSphere(source.root)
      const restore = stage.draw(source, framing)
      try {
        // taken now, in the same task as the draw
        return typeof VideoFrame !== 'undefined'
          ? new VideoFrame(stage.canvas, { timestamp, duration })
          : createImageBitmap(stage.canvas)
      } finally {
        restore()
      }
    },
    dispose: () => stage.dispose(),
  }
  yield* playFrames(renderer, player, schedule, options)
}
