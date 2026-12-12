// SPDX-License-Identifier: Apache-2.0
// The code elements' editing state (docs/spec/code-layer.md, 6).

/** the last error of each element's script, by element id, for the Code popover */
export const codeErrors = $state<Record<string, string>>({})

/**
 * The editing canvas's code clock, shared by every code element on it: at rest each shows
 * its poster time; Play runs the clock from the slider's time, Pause holds it, the slider
 * sets it.
 */
export const codeClock = $state({
  /** seconds; null: each element rests on its own poster time */
  at: null as number | null,
  playing: false,
  /** performance.now() when the clock last started */
  since: 0,
})

/** the longest the slider goes, seconds */
export const CLOCK_MAX = 60

/** the clock's time now, seconds (null at rest) */
export function clockTime(now = performance.now()): number | null {
  if (!codeClock.playing) return codeClock.at
  return (codeClock.at ?? 0) + (now - codeClock.since) / 1000
}

export function playClock(now = performance.now()): void {
  if (codeClock.playing) return
  codeClock.at ??= 0
  codeClock.since = now
  codeClock.playing = true
}

export function pauseClock(now = performance.now()): void {
  if (!codeClock.playing) return
  codeClock.at = clockTime(now)
  codeClock.playing = false
}

export function seekClock(t: number, now = performance.now()): void {
  codeClock.at = Math.max(0, t)
  codeClock.since = now
}
