// SPDX-License-Identifier: MIT
// Types for beats.mjs (beats for video template authors; docs/spec/video.md, 3, Beat grid).
import type { beatGrid } from '../../../artboard/src/video/beats'
import type { AudioClip } from '../../../artboard/src/types'

export { beatTimes, beatsToMs, msToBeats, nearestBeat } from '../../../artboard/src/video/beats'

/** the beat grid of a template's music, or null; `catalog`: the catalogue's path */
export function templateBeatGrid(
  template: { audio?: AudioClip[] },
  catalog?: string,
): ReturnType<typeof beatGrid>
