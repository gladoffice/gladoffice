// SPDX-License-Identifier: Apache-2.0
/**
 * The transport's metronome (docs/spec/music.md, Metronome in the transport): the clicks
 * of `metronomeClicks` scheduled under playback as it runs, and the settings, which are
 * this browser's preferences, never the document's.
 */
import type { Click } from '@gladoffice/music-core'
import type { LoopRange } from './player.svelte'

export interface MetronomeSettings {
  on: boolean
  countIn: 0 | 1 | 2
}

const ON_KEY = 'gladoffice-music-metronome'
const COUNT_IN_KEY = 'gladoffice-music-count-in'

export function readMetronome(): MetronomeSettings {
  try {
    const count = Number(localStorage.getItem(COUNT_IN_KEY))
    return {
      on: localStorage.getItem(ON_KEY) === 'on',
      countIn: count === 1 || count === 2 ? count : 0,
    }
  } catch {
    return { on: false, countIn: 0 }
  }
}

export function writeMetronome(settings: MetronomeSettings): void {
  try {
    localStorage.setItem(ON_KEY, settings.on ? 'on' : 'off')
    localStorage.setItem(COUNT_IN_KEY, String(settings.countIn))
  } catch {
    // storage blocked: the choice lasts while the tab is open
  }
}

/**
 * The clicks that sound between `e0` and `e1` seconds after playback started at `from`
 * seconds into the piece, as seconds after the start; inside a loop the piece wraps from
 * the loop's end to its start.
 */
export function clicksIn(
  clicks: readonly Click[],
  from: number,
  e0: number,
  e1: number,
  loop: LoopRange | null,
): { at: number; accent: boolean }[] {
  const out: { at: number; accent: boolean }[] = []
  let base = 0
  let at = from
  for (let pass = 0; base < e1 && pass < 10_000; pass++) {
    const end = loop ? loop.end : Infinity
    const lo = at + Math.max(0, e0 - base)
    const hi = Math.min(end, at + (e1 - base))
    for (const click of clicks)
      if (!click.countIn && click.seconds >= lo && click.seconds < hi)
        out.push({ at: base + click.seconds - at, accent: click.accent })
    if (!loop || loop.end - loop.start <= 0) break
    base += end - at
    at = loop.start
  }
  return out
}
