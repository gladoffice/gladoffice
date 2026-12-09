// SPDX-License-Identifier: Apache-2.0
// An animation's playback on the canvas (docs/spec/image-editor.md, Animation → Playback):
// every frame not skipped is composed first, each with the shared layers, then shown in turn
// for its delay over the speed, as many times as the loop says. Display only.
import { whileFront, type FrontSignal } from '@gladoffice/platform/front'
import type { PictureDoc } from '../doc'
import { composite } from '../layers/composite'
import type { Layer } from '../pixels'
import { delayOf, framesOf, frameView } from './frames'

export interface Shot {
  frame: Layer
  delay: number
  picture: HTMLCanvasElement
}

/** browsers play a GIF frame of under 20 ms (0 or 1 hundredth) for 100 ms; the frame keeps its delay */
const playDelay = (ms: number): number => (ms < 20 ? 100 : ms)

/** the frames as they play: each frame not skipped, composed with the shared layers */
export function compose(doc: PictureDoc): Shot[] {
  const { width, height } = doc
  return framesOf(doc.layers)
    .filter((f) => f.visible)
    .map((frame) => {
      const pixels = composite(frameView(doc.layers, frame), width, height)
      const picture = document.createElement('canvas')
      picture.width = width
      picture.height = height
      picture
        .getContext('2d')
        ?.putImageData(
          new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, width, height),
          0,
          0,
        )
      return { frame, delay: playDelay(delayOf(frame)), picture }
    })
}

/**
 * Shows `shots` in turn: `show(shot)` for each, for its delay over `speed()`; `plays` times
 * through (0: until stopped), then `show(null)`. Returns the stop, which shows nothing more.
 * Behind its tab it waits on the frame shown and goes on from it in front (docs/spec/shell.md,
 * Background tabs rest).
 */
export function run(
  shots: readonly Shot[],
  plays: number,
  speed: () => number,
  show: (shot: Shot | null) => void,
  front?: FrontSignal,
): () => void {
  let at = 0
  let round = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const step = () => {
    const shot = shots[at]!
    show(shot)
    timer = setTimeout(() => {
      at++
      if (at >= shots.length) {
        at = 0
        round++
        if (plays && round >= plays) return show(null)
      }
      step()
    }, shot.delay / speed())
  }
  if (!shots.length) {
    show(null)
    return () => {}
  }
  return whileFront(front, () => {
    step()
    return () => clearTimeout(timer)
  })
}
