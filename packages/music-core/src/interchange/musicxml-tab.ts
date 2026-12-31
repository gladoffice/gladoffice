// SPDX-License-Identifier: Apache-2.0
/** Tablature staves in MusicXML (docs/spec/music/interchange.md, MusicXML › Tablature). */
import { MAX_CAPO, MAX_STRINGS, MIN_STRINGS, TAB_TUNINGS, type TrackTab } from '../tab'
import { STEP_PITCH, TAB_STRING } from './musicxml-notes'
import { child, children, descendants, number, value, xmlText, type Xml } from './musicxml-xml'

const pitchOf = (node: Xml, step: string, alter: string, octave: string): number =>
  (number(node, octave) + 1) * 12 + (STEP_PITCH[value(node, step)] ?? 0) + number(node, alter)

/** The strings and capo of a `<staff-details>`; without a tuning, a guitar's or a bass's. */
function readTuning(details: Xml | undefined): TrackTab | undefined {
  const tunings = children(details, 'staff-tuning')
  // line 1 is the lowest line, the last string
  const strings = tunings
    .sort((a, b) => Number(b.attrs.line) - Number(a.attrs.line))
    .map((t) => pitchOf(t, 'tuning-step', 'tuning-alter', 'tuning-octave'))
  const capo = number(details, 'capo')
  if (!strings.length)
    strings.push(
      ...(number(details, 'staff-lines', 6) === 4 ? TAB_TUNINGS.bass : TAB_TUNINGS.guitar),
    )
  if (strings.length < MIN_STRINGS || strings.length > MAX_STRINGS) return undefined
  if (strings.some((p) => !(p >= 0 && p <= 127))) return undefined
  return { strings, ...(capo >= 1 && capo <= MAX_CAPO ? { capo } : {}) }
}

const staffOf = (node: Xml) => value(node, 'staff') || '1'

/** A staff's notes in a measure by their time and written pitch. */
function notesOf(measure: Xml, staff: string): Map<string, Xml> {
  const out = new Map<string, Xml>()
  let cursor = 0
  let start = 0
  for (const node of measure.children) {
    if (node.name === 'backup') cursor -= number(node, 'duration')
    if (node.name === 'forward') cursor += number(node, 'duration')
    if (node.name !== 'note') continue
    if (!child(node, 'chord')) {
      start = cursor
      if (!child(node, 'grace')) cursor += number(node, 'duration')
    }
    const pitch = child(node, 'pitch')
    if (!pitch || staffOf(node) !== staff) continue
    const grace = child(node, 'grace') ? 'g' : ''
    out.set(`${start}:${grace}${pitchOf(pitch, 'step', 'alter', 'octave')}`, node)
  }
  return out
}

/** Takes a note's string out of its `<technical>`; its fret follows from the tuning. */
function takeString(note: Xml): string | undefined {
  let string: string | undefined
  for (const notations of children(note, 'notations'))
    for (const technical of children(notations, 'technical')) {
      string ??= value(technical, 'string') || undefined
      technical.children = technical.children.filter((c) => !['string', 'fret'].includes(c.name))
      if (!technical.children.length)
        notations.children = notations.children.filter((c) => c !== technical)
    }
  return string
}

/** A note's parts that say what its twin on the other staff says too, or how it is drawn there. */
const SHARED = new Set(
  'pitch duration voice type dot staff chord grace cue tie stem beam time-modification accidental instrument notations footnote level'.split(
    ' ',
  ),
)
interface Mark {
  /** the `<technical>` or `<articulations>` it is in */
  box?: string
  node: Xml
}
const marksOf = (note: Xml): Mark[] =>
  children(note, 'notations').flatMap((n) =>
    n.children.flatMap((c): Mark[] =>
      c.name === 'technical' || c.name === 'articulations'
        ? c.children.map((node) => ({ box: c.name, node }))
        : [{ node: c }],
    ),
  )
/** What a mark says, without how it is placed. */
const said = (node: Xml): string =>
  node.text.trim() + node.children.map((c) => `<${c.name}>${said(c)}`).join('')

/**
 * Gives a note the marks only its twin on the tablature has, and reports those it cannot take: it
 * has another of the kind, or (`slurred`) its staff has slurs of its own to pair.
 */
function takeMarks(source: Xml, note: Xml, slurred: boolean, dropped: (what: string) => void) {
  const own = marksOf(note)
  for (const { box, node } of marksOf(source)) {
    const same = own.find(
      (m) => m.box === box && m.node.name === node.name && m.node.attrs.type === node.attrs.type,
    )
    if (same && said(same.node) === said(node)) continue
    if (same || ['tied', 'tuplet'].includes(node.name) || (node.name === 'slur' && slurred)) {
      dropped(`${node.name} of the tablature`)
      continue
    }
    const mark = box ? { name: box, attrs: {}, text: '', children: [node] } : node
    note.children.push({ name: 'notations', attrs: {}, text: '', children: [mark] })
  }
  for (const c of source.children)
    if (!SHARED.has(c.name) && !child(note, c.name) && value(c) !== 'normal')
      dropped(`${c.name === 'notehead' ? `${value(c)} notehead` : c.name} of the tablature`)
}

/**
 * A part's tablature, by the staff it belongs to. A tab staff that repeats another staff's notes
 * leaves the measures, its strings and marks on that staff's notes; `linked` holds such staves,
 * `dropped` hears of a mark with no place there. A tab staff with notes of its own stays a staff
 * of notes.
 */
export function readTabs(
  measures: Xml[],
  dropped: (measure: number, what: string) => void,
): { tabs: Map<string, TrackTab>; linked: Set<string> } {
  const tabs = new Map<string, TrackTab>()
  const linked = new Set<string>()
  const attributes = measures.flatMap((m) => children(m, 'attributes'))
  const first = (name: string, staff: string) =>
    attributes.flatMap((a) => children(a, name)).find((c) => (c.attrs.number || '1') === staff)
  const isTab = (staff: string) => value(first('clef', staff), 'sign') === 'TAB'
  const staves = new Set(
    attributes.flatMap((a) => children(a, 'clef')).map((c) => c.attrs.number || '1'),
  )
  for (const staff of staves) {
    const tab = isTab(staff) && readTuning(first('staff-details', staff))
    if (!tab) continue
    for (const a of attributes)
      a.children = a.children.filter(
        (c) => !['clef', 'staff-details'].includes(c.name) || (c.attrs.number || '1') !== staff,
      )
    const own = measures.map((m) => notesOf(m, staff))
    const twin = [...staves].find(
      (s) =>
        s !== staff &&
        !isTab(s) &&
        !tabs.has(s) &&
        own.some((notes) => notes.size) &&
        measures.every((m, i) => {
          const notes = notesOf(m, s)
          return notes.size === own[i]!.size && [...notes.keys()].every((k) => own[i]!.has(k))
        }),
    )
    const to = twin ?? staff
    tabs.set(to, tab)
    const slurred = measures.some((m) =>
      children(m, 'note').some((n) => staffOf(n) === to && descendants(n, 'slur').length),
    )
    for (const [i, m] of measures.entries()) {
      for (const [key, note] of notesOf(m, to)) {
        const source = own[i]!.get(key)!
        const onTab = takeString(source)
        const onStaff = takeString(note)
        const string = onTab ?? onStaff
        if (string) note.attrs[TAB_STRING] = string
        if (source !== note) takeMarks(source, note, slurred, (what) => dropped(i, what))
      }
      if (twin) unlink(m, staff, twin)
    }
    if (twin) linked.add(staff)
  }
  return { tabs, linked }
}

/** Takes a tab staff's notes out of a measure; what else stands on it goes to its twin once. */
function unlink(measure: Xml, staff: string, twin: string) {
  const plain = (node: Xml) =>
    xmlText({
      ...node,
      children: node.children.filter((c) => !['staff', 'voice'].includes(c.name)),
    })
  const there = new Set(
    measure.children.filter((n) => child(n, 'staff') && staffOf(n) === twin).map(plain),
  )
  measure.children = measure.children.flatMap((node): Xml[] => {
    if (staffOf(node) !== staff || (node.name !== 'note' && !child(node, 'staff'))) return [node]
    if (node.name !== 'note') {
      // a `<forward>` is time, not a mark: never a repetition
      if (node.name !== 'forward' && there.has(plain(node))) return []
      child(node, 'staff')!.text = twin
      return [node]
    }
    // the time it took stays, for the `<backup>` after it
    if (child(node, 'chord') || child(node, 'grace')) return []
    return [{ name: 'forward', attrs: {}, text: '', children: children(node, 'duration') }]
  })
}

const tuningXml = (pitch: number, line: number): string => {
  // sharps only: C C# D …
  const names = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B']
  const step = names[pitch % 12]!
  const alter = STEP_PITCH[step] === pitch % 12 ? '' : '<tuning-alter>1</tuning-alter>'
  return `<staff-tuning line="${line}"><tuning-step>${step}</tuning-step>${alter}<tuning-octave>${Math.floor(pitch / 12) - 1}</tuning-octave></staff-tuning>`
}

/** The `<clef>` and `<staff-details>` of the second staff an exported tablature is. */
export const tabStaffXml = (tab: TrackTab): { clef: string; details: string } => ({
  clef: '<clef number="2"><sign>TAB</sign><line>5</line></clef>',
  details: `<staff-details number="2"><staff-lines>${tab.strings.length}</staff-lines>${tab.strings
    .map((pitch, i) => tuningXml(pitch, tab.strings.length - i))
    .reverse()
    .join('')}${tab.capo ? `<capo>${tab.capo}</capo>` : ''}</staff-details>`,
})
