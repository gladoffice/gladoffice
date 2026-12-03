// SPDX-License-Identifier: Apache-2.0
// The tab's playback control (docs/spec/shell.md, Playback control on the tab): the share
// its progress line shows and the clock its popover reads.
import type { PlaybackDetail } from '@gladoffice/platform'

/** The window event for an Escape pressed in an editor frame: an open popover closes. */
export const FRAME_ESCAPE = 'gladoffice-frame-escape'

/** The position as a share of the length, 0 to 1; undefined without a length. */
export function playbackShare(playback: PlaybackDetail | undefined): number | undefined {
  const length = playback?.length
  if (!length || !Number.isFinite(length) || length <= 0) return undefined
  return Math.min(1, Math.max(0, (playback.position ?? 0) / length))
}

/** Seconds as `m:ss`, or `h:mm:ss` from an hour on. */
export function clock(seconds: number | undefined): string {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? (seconds ?? 0) : 0))
  const s = String(whole % 60).padStart(2, '0')
  const minutes = Math.floor(whole / 60)
  if (minutes < 60) return `${minutes}:${s}`
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${s}`
}
