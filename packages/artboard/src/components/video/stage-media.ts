// SPDX-License-Identifier: Apache-2.0
// The clips on the preview stage (docs/spec/video.md, 11, Preview and export): each media
// element's own <video>/<audio> seeked to the moment of its source the export draws at the
// stage's time, at its rate, muted when it is, playing while the preview plays and the clip
// does. The show's player only starts clips; the stage also seeks them.
import type { Timeline } from '../../animation/timeline'
import { clipState } from '../../export/video/scene'
import type { CanvasElement, MediaElement, Page } from '../../types'
import { clipSettings, elementShown } from '../../video/model'

/** how far a playing clip may drift from the stage's clock before it is seeked, s */
const DRIFT = 0.25

/** the page's media elements, groups included */
function mediaOf(els: readonly CanvasElement[], out: MediaElement[] = []): MediaElement[] {
  for (const el of els)
    if (el.type === 'media' && !el.music && !el.hidden) out.push(el)
    else if (el.type === 'group' && !el.hidden) mediaOf(el.children, out)
  return out
}

/** set every clip of `page` under `root` to the moment `local` ms into the scene */
export function syncStageMedia(
  root: HTMLElement,
  page: Page,
  timeline: Pick<Timeline, 'auto' | 'clicks'>,
  local: number,
  opts: { playing: boolean; muted: boolean },
): void {
  for (const el of mediaOf(page.elements)) {
    const node = root.querySelector(`[data-el-id="${CSS.escape(el.id)}"]`)
    const media = node?.querySelector('video, audio') as HTMLMediaElement | null
    if (!media) continue
    const state = elementShown(el, local) ? clipState(timeline, [], el.id, local) : null
    if (!state) {
      if (!media.paused) media.pause()
      continue
    }
    const clip = clipSettings(el)
    const length = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0
    let at = state.seconds
    if (length) at = el.loop ? at % length : Math.min(at, length)
    const ended = !el.loop && length > 0 && state.seconds >= length
    const run = opts.playing && state.running && !ended
    if (media.playbackRate !== clip.rate) {
      // the pitch follows the speed, as in the export; browsers keep it by themselves
      media.preservesPitch = false
      media.playbackRate = clip.rate
    }
    media.muted = opts.muted || clip.muted
    if (Math.abs(media.currentTime - at) > (run ? DRIFT : 0.01)) media.currentTime = at
    if (run && media.paused) void Promise.resolve(media.play()).catch(() => undefined)
    else if (!run && !media.paused) media.pause()
  }
}
