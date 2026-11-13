// SPDX-License-Identifier: Apache-2.0
/** The timeline's arithmetic (docs/spec/audio.md, Editor): kept apart from the canvases. */
import type { Track } from '@gladoffice/audio-core'

/** where the track's clips meet, as x in the view (Split shows there) */
export function clipEdges(track: Track, scroll: number, zoom: number, width: number): number[] {
  return track.clips
    .map((clip) => Math.round((clip.at - scroll) / zoom))
    .filter((x) => x > 0 && x < width)
}
