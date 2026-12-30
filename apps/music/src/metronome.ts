// SPDX-License-Identifier: Apache-2.0
/**
 * The transport's metronome (docs/spec/music.md, Metronome in the transport): the clicks
 * of `metronomeClicks` scheduled under playback as it runs, and the settings, which are
 * this browser's preferences, never the document's.
 */
import type { Click } from '@gladoffice/music-core'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import type { LoopRange } from './player.svelte'

export interface MetronomeSettings {
  on: boolean
  countIn: 0 | 1 | 2
}

const ON_KEY = 'gladoffice.music.metronome'
const COUNT_IN_KEY = 'gladoffice.music.countIn'

const GRID_KEY = 'gladoffice.music.recordGrid'
/** what a recorded take snaps to: eighths, 16ths or 32nds */
export type RecordGrid = 8 | 16 | 32
export const readRecordGrid = (): RecordGrid => {
  const grid = Number(readLocalPref(GRID_KEY))
  return grid === 8 || grid === 32 ? grid : 16
}
export const writeRecordGrid = (grid: RecordGrid) => writeLocalPref(GRID_KEY, String(grid))

export function readMetronome(): MetronomeSettings {
  const count = Number(readLocalPref(COUNT_IN_KEY))
  return { on: readLocalPref(ON_KEY) === 'on', countIn: count === 1 || count === 2 ? count : 0 }
}

export function writeMetronome(settings: MetronomeSettings): void {
  writeLocalPref(ON_KEY, settings.on ? 'on' : 'off')
  writeLocalPref(COUNT_IN_KEY, String(settings.countIn))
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
