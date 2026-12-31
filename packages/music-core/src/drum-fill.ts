// SPDX-License-Identifier: Apache-2.0
/**
 * Drum fills (docs/spec/music/editor.md, Accompaniment styles › Drum fills): with
 * `global.fills` the kit leads from the end of each section into what comes next.
 */
import type { TimelineBar } from './arrange'
import { STEP_BEATS } from './arrange-tempo'
import type { DrumPattern, MusicDoc, Track } from './model'

/** the snare over the fill, a share of the pattern's own loudest hit; a shorter fill is its end */
const SNARE = [0.6, 0, 0.6, 0.45, 0.7, 0.6, 0.85, 1]

/** The 16ths a fill takes: half a bar of 4/4 or more, a beat of a compound or a short bar. */
function fillSteps([count, unit]: TimelineBar['timeSig'], steps: number): number {
  const wanted = unit === 8 && count % 3 === 0 && count > 3 ? 6 : steps >= 16 ? 8 : 4
  return Math.min(wanted, steps >> 1)
}

/**
 * A drum row as it plays in the bar: its pattern, ended by the fill in a section's last bar
 * and, after a jump to a Fine or a coda, in the bar the section really ends with.
 * The song's last bar leads nowhere, and a bar's own pattern plays as written.
 */
export function drumRow(
  doc: MusicDoc,
  track: Track,
  { steps }: DrumPattern,
  bars: TimelineBar[],
  index: number,
): number[] {
  const { section, bar, beats, timeSig, pass } = bars[index]!
  const next = bars[index + 1]
  const last =
    next && (bar === section.bars.length || next.section !== section || next.pass !== pass)
  if (!doc.global.fills || !last || section.bars[bar - 1]!.patterns?.[track.id]) return steps
  const length = Math.floor(beats / STEP_BEATS)
  const fill = fillSteps(timeSig, length)
  const top = Math.max(...steps)
  const played: Record<string, (i: number) => number> = {
    kick: (i) => (i ? 0 : 1),
    snare: (i) => SNARE[SNARE.length - fill + i]!,
    // the hand is on the snare
    hat: () => 0,
  }
  const own = played[track.instrument.preset]
  if (!own || !top) return steps
  const from = length - fill
  return Array.from({ length }, (_, i) => (i < from ? (steps[i] ?? 0) : own(i - from) * top))
}
