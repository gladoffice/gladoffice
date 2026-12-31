// SPDX-License-Identifier: Apache-2.0
/**
 * The measure-level MusicXML elements the model does not hold, kept as written in the bar
 * (docs/spec/music/score-model.md, Kept MusicXML elements; interchange.md, MusicXML).
 */
import { MAX_KEPT_IN_BAR } from '../file'
import { setBarClef } from '../clefs'
import { DRUM_PRESETS, type Bar, type TrackClef } from '../model'
import { fits, nest, type Report } from './musicxml-notes'
import type { DirectionMark, DirectionMarks } from './musicxml-directions'
import { readClef, type SourcePart } from './musicxml-parts'
import { xmlText, type Xml } from './musicxml-xml'

const element = (name: string, children: Xml[] = [], text = ''): Xml => ({
  name,
  attrs: {},
  children,
  text,
})
/** A barline right of the bar: placed at the bar's end once its length is known. */
export const BAR_END = Infinity

/** Keeps `node` in bar `mi` for `track` at `at`; each `what` is reported kept or dropped. */
export function keepInBar(
  bars: Bar[],
  mi: number,
  track: string,
  at: number,
  node: Xml,
  what: string[],
  report: Report,
): void {
  const xml = xmlText(node)
  const bar = bars[mi]!
  const kept = fits(xml, bar.extra?.length ?? 0, MAX_KEPT_IN_BAR)
  if (kept) (bar.extra ??= []).push({ track, at: Math.max(0, Math.round(at)), xml })
  for (const w of what) report(kept ? 'kept' : 'dropped', w)
}

/**
 * A direction type as a `<direction>` of its own: the direction's attributes, the type and
 * the voice in the score; offset and staff are the bar entry's place.
 */
export const asDirection = (direction: Xml, path: Xml[], voice?: number): Xml => ({
  ...direction,
  children: [nest(path), ...(voice ? [element('voice', [], String(voice))] : [])],
})

/** Keeps a direction's types behind `keys` in bar `mi` of `track`, as written. */
export function keepMarks(
  bars: Bar[],
  d: DirectionMark,
  keys: string[],
  mi: number,
  track: string,
  voices?: Map<string, number>,
  what: string[] = [],
): void {
  const paths = [...new Set(keys.map((k) => d.sources?.[k as keyof DirectionMarks]))]
  const voice = d.voice ? (voices?.get(d.voice) ?? 1) : undefined
  let kept = 0
  for (const path of paths)
    if (d.node && path)
      keepInBar(
        bars,
        mi,
        track,
        d.at,
        asDirection(d.node, path, voice),
        kept++ ? [] : what,
        d.report,
      )
  if (!kept) for (const w of what) d.report('dropped', w)
}

/** Attribute children the model holds, or that only structure the part. */
const HELD_ATTRIBUTES = ['divisions', 'key', 'time', 'staves', 'transpose', 'instruments']
/** Kept without a report, as ignoring them was: presentation. */
const SILENT = ['clef', 'staff-details', 'measure-style', 'bar-style']

/**
 * An `<attributes>`'s children the model does not hold, per staff (their `number`), each as
 * an `<attributes>` with that number left out: `seen` holds the staves whose first clef the
 * score already took, `change` gets their later ones, of which it keeps those no track can have.
 */
export function keptAttributes(
  node: Xml,
  seen: Set<string>,
  change: (staff: string, clef: TrackClef | undefined, node: Xml) => void,
): { staff: string; node: Xml; what: string[] }[] {
  const byStaff = new Map<string, Xml[]>()
  for (const c of node.children) {
    if (HELD_ATTRIBUTES.includes(c.name)) continue
    const staff = c.attrs.number ?? '1'
    if (c.name === 'clef' && !seen.has(staff)) {
      seen.add(staff)
      continue
    }
    if (c.name === 'clef') {
      const clef = readClef(c)
      change(staff, clef, { ...node, children: [withoutNumber(c)] })
      if (clef) continue
    }
    byStaff.set(staff, [...(byStaff.get(staff) ?? []), withoutNumber(c)])
  }
  return [...byStaff].map(([staff, kept]) => ({
    staff,
    node: { ...node, children: kept },
    what: kept.flatMap((c) =>
      c.name === 'measure-style'
        ? c.children.filter((m) => m.name !== 'multiple-rest').map((m) => `measure-style ${m.name}`)
        : SILENT.includes(c.name)
          ? []
          : [`attributes ${c.name}`],
    ),
  }))
}

/** An attributes child without the staff `number` it names: the track is that staff. */
const withoutNumber = (node: Xml): Xml => ({
  ...node,
  attrs: Object.fromEntries(Object.entries(node.attrs).filter(([k]) => k !== 'number')),
})

/** A later clef of a staff where the source writes it; `clef` is none for one no track can have. */
export interface ClefChange {
  staff: string
  measure: number
  at: number
  clef?: TrackClef
  node: Xml
  report: Report
}
/**
 * A part's clef changes on its bars (format-ops.md, Tracks › Clef changes). One inside a bar is
 * read from the next bar on and also kept as written; after a kept clef the next change is
 * written even where the score reads that clef anyway, as an export needs it.
 */
export function placeClefs(
  part: SourcePart,
  changes: ClefChange[],
  bars: Bar[],
  lengths: number[],
): void {
  const shown = new Map<string, TrackClef | undefined>(part.clefs)
  for (const c of [...changes].sort((a, b) => a.measure - b.measure || a.at - b.at)) {
    const track = part.tracks.get(c.staff)
    if (!track || DRUM_PRESETS.includes(track.instrument.preset)) continue
    const late = c.at > 1e-6
    const inside = late && c.at < lengths[c.measure]! - 1e-6
    const target = bars[c.measure + (late ? 1 : 0)]
    if (c.clef && inside) {
      keepInBar(bars, c.measure, track.id, c.at, c.node, [], c.report)
      c.report('approximated', 'clef change inside a bar shown from the next bar')
    }
    if (c.clef && target && (inside || part.ours || shown.get(c.staff) !== c.clef))
      setBarClef(target, track.id, c.clef)
    shown.set(c.staff, c.clef)
  }
}

/** The barline's children the model does not hold, and their reports. */
export function keptBarline(
  node: Xml,
): { node: Xml; at: 'start' | 'end' | 'here'; what: string[] } | undefined {
  const kept = node.children.filter((c) => !['repeat', 'ending', 'segno', 'coda'].includes(c.name))
  if (!kept.length) return undefined
  const location = node.attrs.location ?? 'right'
  return {
    node: { ...node, children: kept },
    at: location === 'left' ? 'start' : location === 'right' ? 'end' : 'here',
    what: kept.filter((c) => !SILENT.includes(c.name)).map((c) => `barline ${c.name}`),
  }
}

/** A measure child the importer does not read, without its staff; and that staff. */
export function keptOther(node: Xml, measure: Xml): { staff: string; node: Xml } {
  // figured bass belongs to the note after it, so to that note's staff
  const next =
    node.name === 'figured-bass'
      ? measure.children.slice(measure.children.indexOf(node)).find((c) => c.name === 'note')
      : undefined
  const staff = (
    node.children.find((c) => c.name === 'staff') ?? next?.children.find((c) => c.name === 'staff')
  )?.text.trim()
  // a duration counts the source's divisions, which an export does not keep: without one, a
  // figure lasts its note
  return {
    staff: staff || '1',
    node: {
      ...node,
      children: node.children.filter((c) => !['staff', 'duration'].includes(c.name)),
    },
  }
}

/**
 * Each bar's entries inside the bar, by track and time; at one time in source order, so a
 * bracket that stops where the next starts stays before it.
 */
export function finishKept(bars: Bar[], lengths: number[], tracks: string[]): void {
  bars.forEach((bar, i) => {
    if (!bar.extra) return
    for (const x of bar.extra) x.at = Math.min(x.at, lengths[i]!)
    bar.extra.sort((a, b) => tracks.indexOf(a.track) - tracks.indexOf(b.track) || a.at - b.at)
  })
}
