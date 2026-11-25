// SPDX-License-Identifier: Apache-2.0
// The audio lanes with many clips (docs/spec/video.md, 3, Audio rows, Many clips): which
// clips are drawn, how wide, and which a box over the lanes touches.
import type { AudioClip } from '../../types'

/** the least a clip is drawn wide, px: a click finds it at any zoom */
const CLIP_MIN = 12
/** under this width, px, a clip has no trim edges: a press anywhere on it moves it */
export const EDGES_MIN = 30

/** a clip's drawn width, px */
export const clipWidth = (px: (ms: number) => number, clip: AudioClip): number =>
  Math.max(CLIP_MIN, px(clip.duration))

/** the tracks' visible range, px from the tracks' start */
export interface View {
  left: number
  width: number
}

/**
 * the clips within half a view of the visible range (drawn), and `keep` (the clip whose
 * popover shows) wherever it is: all of them with no view to measure (`null`, or a width
 * of 0), none but `keep` before the view is looked for (`undefined`, the first render)
 */
export function nearView(
  clips: AudioClip[],
  px: (ms: number) => number,
  view: View | null | undefined,
  keep: string | null,
): AudioClip[] {
  if (view === undefined) return clips.filter((c) => c.id === keep)
  if (!view || view.width <= 0) return clips
  const lo = view.left - view.width / 2
  const hi = view.left + view.width * 1.5
  return clips.filter((c) => {
    if (c.id === keep) return true
    const x = px(c.start)
    return x < hi && x + clipWidth(px, c) > lo
  })
}

/** a lane's clips and its track's box in the window */
interface LaneBox {
  clips: AudioClip[]
  left: number
  top: number
  bottom: number
}

/** the ids of the clips (as drawn) a box in the window touches, on the lanes it crosses */
export function boxPick(
  lanes: LaneBox[],
  box: { x0: number; x1: number; y0: number; y1: number },
  px: (ms: number) => number,
): string[] {
  const [x0, x1] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)]
  const [y0, y1] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)]
  return lanes
    .filter((l) => l.top < y1 && l.bottom > y0)
    .flatMap((l) =>
      l.clips.filter((c) => {
        const x = l.left + px(c.start)
        return x < x1 && x + clipWidth(px, c) > x0
      }),
    )
    .map((c) => c.id)
}
