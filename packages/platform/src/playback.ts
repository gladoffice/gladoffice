// SPDX-License-Identifier: Apache-2.0
/**
 * The playback report an editor sends the shell's tab (docs/spec/shell.md, Playback control
 * on the tab): a change of state at once, the moving position at most 4 times a second,
 * nothing while silent.
 */
import type { EditorContext, PlaybackDetail } from './types'

/** What the editor plays now, read whenever the reporter asks. */
export interface PlaybackSnapshot extends PlaybackDetail {
  /** it sounds now */
  playing: boolean
  /** false: nothing the tab could control sounds (an effect sound alone): a plain report */
  controls?: boolean
}

export interface PlaybackReporter {
  /** something may have changed: report it now, or soon if only the position moved */
  update(): void
  /** the editor goes away: a tab that heard it sound hears it stop */
  dispose(): void
}

/** a quarter second: at most 4 position reports a second */
export const PLAYBACK_REPORT_MS = 250

const silent = (state: PlaybackSnapshot) => !state.playing && !state.paused

function detailOf(state: PlaybackSnapshot): PlaybackDetail {
  return {
    paused: !state.playing && !!state.paused,
    ...(state.position !== undefined ? { position: state.position } : {}),
    ...(state.length !== undefined ? { length: state.length } : {}),
    ...(state.seekable !== undefined ? { seekable: state.seekable } : {}),
  }
}

/**
 * Report `read()` through `report` (the context's `onPlaying`). While it plays, the
 * reporter polls `read` itself, so a position that moves without an event is heard too.
 */
export function playbackReporter(
  report: EditorContext['onPlaying'],
  read: () => PlaybackSnapshot,
  every = PLAYBACK_REPORT_MS,
): PlaybackReporter {
  let last: PlaybackSnapshot = { playing: false }
  let sentAt = -Infinity
  let trailing: ReturnType<typeof setTimeout> | undefined
  let poll: ReturnType<typeof setInterval> | undefined
  let disposed = false

  const send = (state: PlaybackSnapshot) => {
    clearTimeout(trailing)
    trailing = undefined
    last = state
    sentAt = Date.now()
    if (silent(state)) report?.(false)
    else if (state.controls === false) report?.(state.playing)
    else report?.(state.playing, detailOf(state))
    if (state.playing && poll === undefined) poll = setInterval(update, every)
    else if (!state.playing && poll !== undefined) {
      clearInterval(poll)
      poll = undefined
    }
  }

  function update(): void {
    if (disposed) return
    const now = read()
    if (silent(now) && silent(last)) return
    const urgent =
      silent(now) !== silent(last) ||
      now.playing !== last.playing ||
      !!now.paused !== !!last.paused ||
      now.controls !== last.controls ||
      now.seekable !== last.seekable ||
      now.length !== last.length
    if (urgent) return send(now)
    if (now.position === last.position) return
    const wait = sentAt + every - Date.now()
    if (wait <= 0) return send(now)
    trailing ??= setTimeout(() => {
      trailing = undefined
      update()
    }, wait)
  }

  return {
    update,
    dispose() {
      if (disposed) return
      disposed = true
      clearTimeout(trailing)
      clearInterval(poll)
      if (!silent(last)) report?.(false)
    },
  }
}
