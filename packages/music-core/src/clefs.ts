// SPDX-License-Identifier: Apache-2.0
/**
 * Clef changes inside a piece (docs/spec/music/format-ops.md, Tracks › Clef changes): a bar's
 * `clefs` hold from its start to the track's next change, on through the sections as written.
 */
import { TRACK_CLEFS, type Bar, type MusicDoc, type TrackClef } from './model'

type BarClefs = NonNullable<Bar['clefs']>
/** Per bar: its own changes, and the change each track is read in there (none: the track's clef). */
export type HeldClefs = Map<Bar, { own?: BarClefs; held: BarClefs }>

export const hasClefs = (doc: MusicDoc) => doc.sections.some((s) => s.bars.some((b) => b.clefs))

export function heldClefs(doc: MusicDoc): HeldClefs {
  const out: HeldClefs = new Map()
  let held: BarClefs = {}
  for (const section of doc.sections)
    for (const bar of section.bars) {
      if (bar.clefs) held = { ...held, ...bar.clefs }
      out.set(bar, { ...(bar.clefs ? { own: bar.clefs } : {}), held })
    }
  return out
}

/** The clef change that holds in a bar (1-based) of a section; undefined: the track's own clef. */
export function clefChangeAt(
  doc: MusicDoc,
  track: string,
  at: { section: string; bar: number },
): TrackClef | undefined {
  const bar = doc.sections.find((s) => s.id === at.section)?.bars[at.bar - 1]
  return bar && heldClefs(doc).get(bar)?.held[track]
}

/** Writes a track's change at a bar's start; none takes it away, and what is then empty. */
export function setBarClef(bar: Bar, track: string, clef?: TrackClef): void {
  const { [track]: _old, ...others } = bar.clefs ?? {}
  const clefs = clef ? { ...others, [track]: clef } : others
  if (Object.keys(clefs).length) bar.clefs = clefs
  else delete bar.clefs
}

/** A bar of the file changes the clef of a track that is none of the notes tracks. */
export const clefsProblem = (bar: Bar, isNotes: (track: string) => boolean): string | undefined =>
  Object.keys(bar.clefs ?? {}).find((track) => !isNotes(track))

/** The bar string's clef marks: `clef[melody]=bass`. */
export const writeClefs = (bar: Bar): string[] =>
  Object.entries(bar.clefs ?? {}).map(([track, clef]) => `clef[${track}]=${clef}`)

const CLEF_MARK = new RegExp(`^clef\\[([^\\]]+)\\]=(${TRACK_CLEFS.join('|')})$`)
/** Reads a clef mark into a bar; false when the token is another mark. */
export function readClef(token: string, bar: Pick<Bar, 'clefs'>): boolean {
  const mark = CLEF_MARK.exec(token)
  if (mark) setBarClef(bar as Bar, mark[1]!, mark[2] as TrackClef)
  return !!mark
}
