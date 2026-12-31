// SPDX-License-Identifier: Apache-2.0
import type { Track } from './model'

/** The track plays as recorded: from 0, whole or cut into clips that adjoin, nothing set on it. */
export function asRecorded(track: Track): boolean {
  if (track.mute || track.volume !== 1 || track.pan || track.ducking || track.curves) return false
  let end = 0
  return [...track.clips]
    .sort((a, b) => a.at - b.at)
    .every((clip) => {
      const adjoins = clip.at === end
      end += clip.length
      return adjoins && (clip.volume ?? 1) === 1 && !clip.fadeIn && !clip.fadeOut
    })
}
