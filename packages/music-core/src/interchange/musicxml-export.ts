// SPDX-License-Identifier: Apache-2.0
/** MusicXML 4.0 serialization; generated accompaniment is materialized from arrange(). */
import { arrange, playOrder } from '../arrange'
import { rampBars } from '../arrange-tempo'
import {
  DRUM_PRESETS,
  VOICE_NUMBERS,
  barEvents,
  defaultMaster,
  defaultMix,
  defaultParams,
  eventPitches,
  tiedPitches,
  sectionContexts,
  timeVoice,
  tupletGroupAt,
  voiceEvents,
  voicesIn,
  type Bar,
  type MusicDoc,
  type NoteEvent,
  type TimeSig,
  type TrackClef,
} from '../model'
import { heldClefs } from '../clefs'
import { grandStaffParts, trackClef, trackTranspose } from '../tracks'
import { UNKNOWN_LYRIC_LANG } from '../lyric-versions'
import { programForPreset } from './gm'
import { lostCurves, lostMetadata, type InterchangeNote } from './report'
import { escapeMarkup as x } from '@gladoffice/platform/escape'
import { fragments, TYPES } from './musicxml-notes'
import { identificationXml } from './musicxml-meta'
import { MAJOR_KEYS, MINOR_KEYS, soundDynamics } from './musicxml-directions'
import { OUR_PART } from './musicxml-parts'
import { tabStaffXml } from './musicxml-tab'
import { tabNotes, tabOf } from '../tab'
import { ACCEL_WORDS, RESTORE_WORDS, RIT_WORDS, writtenTempo } from './musicxml-tempo'
import { child, readXml } from './musicxml-xml'
import { keyName, midiOf, parseKey, spell, type KeyInfo, type Spelled } from '../theory'
import { writtenChord, writtenEvent, writtenKey } from '../written-key'

/** A track's clef as MusicXML writes it (docs/spec/music.md, Tracks › Clef). */
const CLEF_XML: Record<TrackClef, string> = {
  treble: '<clef><sign>G</sign><line>2</line></clef>',
  bass: '<clef><sign>F</sign><line>4</line></clef>',
  alto: '<clef><sign>C</sign><line>3</line></clef>',
  tenor: '<clef><sign>C</sign><line>4</line></clef>',
}

const tag = (name: string, content: string | number) => `<${name}>${content}</${name}>`
const direction = (content: string, extra = '') =>
  `<direction><direction-type>${content}</direction-type>${extra}</direction>`
const sound = (attrs: string) => `<sound ${attrs}/>`
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
const lcm = (a: number, b: number) => (a / gcd(a, b)) * b
function denominator(n: number): number {
  for (let d = 1; d <= 768; d++) if (Math.abs(n * d - Math.round(n * d)) < 1e-7) return d
  throw new Error('MusicXML: duration has no exact MusicXML division')
}
const STEPS = 'CDEFGAB'
/** A key's spelling rules; an unknown key spells as C major. */
const keyInfo = (key: string): KeyInfo => parseKey(key) ?? parseKey('C major')!
/** A spelled pitch: as the bar's key spells it (Bb in F major, A# in D major), or `noteSpelling`. */
function pitchXml(s: Spelled): string {
  return `<pitch><step>${STEPS[s.letter]}</step>${s.alt ? tag('alter', s.alt) : ''}<octave>${s.octave}</octave></pitch>`
}
function keyXml(key: string, report: InterchangeNote[]): string {
  const [tonic, mode] = key.split(' ')
  const fifths = (mode === 'minor' ? MINOR_KEYS : MAJOR_KEYS).indexOf(tonic!) - 7
  if (fifths < -7) {
    report.push({ kind: 'approximated', what: `unrepresentable key ${key} exported as C major` })
    return '<key><fifths>0</fifths><mode>major</mode></key>'
  }
  return `<key><fifths>${fifths}</fifths><mode>${mode === 'minor' ? 'minor' : 'major'}</mode></key>`
}
const timeXml = (time: TimeSig) =>
  `<time><beats>${time[0]}</beats><beat-type>${time[1]}</beat-type></time>`

export interface ExportBar {
  bar: Bar
  key: string
  timeSig: TimeSig
  ticks: number
  sectionStart?: true
  endingFrom?: Bar
  /** the clef change each track is read in (Tracks › Clef changes) */
  held?: Bar['clefs']
}
function writtenBars(doc: MusicDoc, report: InterchangeNote[]): ExportBar[] {
  if (doc.sections.length !== 1 || doc.form.length !== 1 || doc.form[0] !== doc.sections[0]?.id)
    report.push({
      kind: 'approximated',
      what: 'section/form structure written in form order without section identities',
    })
  const clefs = heldClefs(doc)
  return doc.form.flatMap((id) => {
    const section = doc.sections.find((s) => s.id === id)
    if (!section) throw new Error(`MusicXML: missing section ${id}`)
    const contexts = sectionContexts(doc, section)
    const written: ExportBar[] = section.bars.map((bar, i) => ({
      bar: structuredClone(bar),
      ...contexts[i]!,
      held: clefs.get(bar)!.held,
      ...(i === 0 && { sectionStart: true as const }),
    }))
    // Alternate endings share the tie from the last bar played before the fork.
    if (section.bars.some((bar) => bar.ending)) {
      let previous: Bar | undefined
      for (const { index } of playOrder(section.bars)) {
        const entry = written[index]!
        if (entry.bar.ending && previous) entry.endingFrom = previous
        previous = entry.bar
      }
    }
    return written
  })
}
/** Materialize one written occurrence at a time so repeats remain written for notes tracks. */
export function materialize(doc: MusicDoc, bars: ExportBar[]): void {
  const auto = doc.tracks.filter((t) => t.kind === 'auto')
  if (!auto.length) return
  // arrange() on a linear projection keeps section/bar pattern overrides but does not
  // multiply repeats or navigation. Sound generation never chooses new source pitches.
  const projection = structuredClone(doc)
  projection.sections = [{ id: 'score', name: 'Score', bars: [] }]
  projection.form = ['score']
  for (const id of doc.form) {
    const section = doc.sections.find((s) => s.id === id)!
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((source, i) => {
      const bar = structuredClone(source)
      delete bar.repeatStart
      delete bar.repeatEnd
      delete bar.ending
      delete bar.jump
      delete bar.segno
      delete bar.fine
      delete bar.toCoda
      delete bar.coda
      bar.key = contexts[i]!.key
      bar.timeSig = contexts[i]!.timeSig
      bar.patterns = { ...section.patterns, ...bar.patterns }
      projection.sections[0]!.bars.push(bar)
    })
  }
  const arranged = arrange(projection)
  for (const track of auto) {
    const events = arranged.tracks.find((t) => t.track.id === track.id)!.events
    bars.forEach((entry, bi) => {
      const barStart = arranged.bars[bi]!.start * 48
      const barEnd = barStart + entry.ticks
      const overlapping = events.filter(
        (e) => e.start * 48 < barEnd - 1e-6 && (e.start + e.dur) * 48 > barStart + 1e-6,
      )
      const boundaries = [
        ...new Set([
          barStart,
          barEnd,
          ...overlapping.flatMap((e) => [
            Math.max(barStart, Math.round(e.start * 16) * 3),
            Math.min(barEnd, Math.round((e.start + e.dur) * 16) * 3),
          ]),
        ]),
      ].sort((a, b) => a - b)
      const output: NoteEvent[] = []
      for (let i = 0; i < boundaries.length - 1; i++) {
        const start = boundaries[i]!,
          end = boundaries[i + 1]!
        if (end <= start) continue
        const active = overlapping.filter(
          (e) =>
            Math.round(e.start * 16) * 3 <= start && Math.round((e.start + e.dur) * 16) * 3 >= end,
        )
        const pitches = [...new Set(active.flatMap((e) => e.pitches))].sort((a, b) => a - b)
        const continuation =
          pitches.length > 0 &&
          pitches.every((p) =>
            active.some(
              (e) => e.pitches.includes(p) && Math.round((e.start + e.dur) * 16) * 3 > end,
            ),
          )
        const event: NoteEvent = {
          pitch: pitches[0] ?? null,
          dur: { base: 4 },
          ...(pitches.length > 1 ? { chord: pitches.slice(1) } : {}),
          ...(active.length ? { vel: Math.max(...active.map((e) => e.vel)) } : {}),
          ...(continuation ? { tie: true } : {}),
        }
        output.push(...fragments(event, end - start))
      }
      entry.bar.notes[track.id] = output
    })
  }
}
function harmonyXml(symbol: string): string {
  if (symbol === 'N.C.')
    return '<harmony><root><root-step>C</root-step></root><kind>none</kind></harmony>'
  const match = /^([A-G])([#b]{0,2})(.*?)(?:\/([A-G])([#b]{0,2}))?$/.exec(symbol)
  if (!match) throw new Error(`MusicXML: cannot write chord symbol ${symbol}`)
  const alter = (s: string) => [...s].reduce((n, c) => n + (c === '#' ? 1 : -1), 0)
  return `<harmony><root><root-step>${match[1]}</root-step>${match[2] ? tag('root-alter', alter(match[2])) : ''}</root><kind text="${x(match[3]!)}">other</kind>${match[4] ? `<bass><bass-step>${match[4]}</bass-step>${match[5] ? tag('bass-alter', alter(match[5])) : ''}</bass>` : ''}</harmony>`
}
/** The roots a kept element may have, on a note and in a bar (score-model.md, Kept MusicXML elements). */
const NOTE_ROOTS = ['cue', 'lyric', 'play', 'listen']
const NOTATION_ROOTS = [
  'technical',
  'articulations',
  'ornaments',
  'dynamics',
  'glissando',
  'slide',
  'non-arpeggiate',
  'arpeggiate',
  'accidental-mark',
  'other-notation',
  'footnote',
  'level',
]
const BAR_ROOTS = [
  'direction',
  'attributes',
  'barline',
  'sound',
  'figured-bass',
  'grouping',
  'link',
  'bookmark',
  'listening',
]
/**
 * The kept elements an export may write: one well-formed element (no DTD, no entity) of a
 * root its level allows, never a divisions change; any other is reported, not written.
 */
function writable<T extends { xml: string }>(
  list: readonly T[],
  roots: readonly string[],
  report: InterchangeNote[],
): (T & { root: string })[] {
  return list.flatMap((x) => {
    let root: string
    try {
      // a declaration, DOCTYPE, comment or CDATA belongs to a document, never inside one
      if (/<[?!]/.test(x.xml)) throw new Error('not an element')
      const node = readXml(x.xml)
      root = node.name === 'attributes' && child(node, 'divisions') ? 'divisions' : node.name
    } catch {
      root = 'not well-formed'
    }
    if (roots.includes(root)) return [{ ...x, root }]
    report.push({ kind: 'dropped', what: `kept MusicXML element not written: ${root}` })
    return []
  })
}
/** Words a reader takes as a tempo, as `readDirection` reads them. */
const tempoWord = (w: string) =>
  [RESTORE_WORDS, RIT_WORDS, ACCEL_WORDS].some((re) => re.test(w.replace(/\s+/g, ' ').trim()))
/** How a hairpin `end` is written: after a text crescendo with dashes, as their stop. */
type EndKind = 'dashes' | 'wedge'
function eventDirections(
  e: NoteEvent,
  voice: number,
  end: EndKind | undefined,
  units: (ticks: number) => number,
  tempo: () => number,
): string {
  let out = ''
  const v = tag('voice', voice)
  if (e.rehearsal !== undefined) out += direction(tag('rehearsal', x(e.rehearsal)), v)
  // "a tempo" or "Tempo I" with the tempo playing there, so a reader keeps that tempo
  // instead of restoring it again where its words stand; a rit. or accel. in words is only
  // shown (the model's ramps are `ramp`), and so a reader plays none (interchange.md, MusicXML)
  if (e.words?.length)
    out += direction(
      e.words.map((w) => tag('words', x(w))).join('</direction-type><direction-type>'),
      v + (e.words.some(tempoWord) ? sound(`tempo="${tempo()}"`) : ''),
    )
  if (e.tech)
    out += direction(
      tag('words', e.tech === 'pizz' ? 'pizz.' : 'arco'),
      v + sound(`pizzicato="${e.tech === 'pizz' ? 'yes' : 'no'}"`),
    )
  if (e.ottava)
    out += direction(
      e.ottava === 'end'
        ? '<octave-shift type="stop"/>'
        : `<octave-shift type="${e.ottava.endsWith('a') ? 'down' : 'up'}" size="${e.ottava.startsWith('15') ? 15 : 8}"/>`,
      v,
    )
  if (e.dyn)
    out += direction(
      `<dynamics>${e.dyn === 'fzp' ? '<other-dynamics>fzp</other-dynamics>' : `<${e.dyn}/>`}</dynamics>`,
      v,
    )
  if (e.soundLevel !== undefined)
    out += direction('<words></words>', v + sound(`dynamics="${soundDynamics(e.soundLevel)}"`))
  if (e.hairpin === 'end' && end === 'dashes')
    out += direction('<dashes type="stop" number="1"/>', v)
  else if (e.hairpin === 'end') out += direction('<wedge type="stop"/>', v)
  if ((e.hairpin === 'cresc' || e.hairpin === 'dim') && e.hairpinText)
    out += direction(
      `${tag('words', x(e.hairpinText.text))}${e.hairpinText.dashes ? '</direction-type><direction-type><dashes type="start" number="1"/>' : ''}`,
      v,
    )
  else if (e.hairpin === 'cresc' || e.hairpin === 'dim')
    out += direction(`<wedge type="${e.hairpin === 'cresc' ? 'crescendo' : 'diminuendo'}"/>`, v)
  if (e.pedal)
    out += direction(
      `<pedal type="${{ down: 'start', up: 'stop', change: 'change' }[e.pedal]}"/>`,
      v,
    )
  // schema 4: pedal marks inside the event, at their offset from its start
  for (const mark of e.pedalAt ?? [])
    out += direction(
      `<pedal type="${{ down: 'start', up: 'stop', change: 'change' }[mark.pedal]}"/>`,
      tag('offset', units(mark.at)) + v,
    )
  return out
}
const ORNAMENT_TAGS: Record<NonNullable<NoteEvent['orn']>['type'], string> = {
  trill: 'trill-mark',
  turn: 'turn',
  delayedTurn: 'delayed-turn',
  invertedTurn: 'inverted-turn',
  delayedInvertedTurn: 'delayed-inverted-turn',
  mordent: 'mordent',
  invertedMordent: 'inverted-mordent',
}
const ACCIDENTAL_NAMES: Record<number, string> = {
  [-2]: 'flat-flat',
  [-1]: 'flat',
  0: 'natural',
  1: 'sharp',
  2: 'double-sharp',
}
const C_MAJOR = keyInfo('C major')
/**
 * A sounding note as written or as the key spells it, unless its ornament shows an accidental
 * that stands on a letter that spelling does not neighbour: then on the letter next to that
 * one, so the accidental reads back as written (interchange.md, MusicXML export).
 */
function noteSpelling({ orn, spelled }: NoteEvent, pitch: number, key: KeyInfo): Spelled {
  for (const [aux, acc, direction] of [
    [orn?.upper, orn?.accUpper, 1],
    [orn?.lower, orn?.accLower, -1],
  ] as const) {
    if (aux === undefined || acc === undefined) continue
    const shown = spell(aux - acc, C_MAJOR)
    if (shown.alt) continue
    const total = shown.letter - direction
    const letter = (total + 7) % 7
    const octave = shown.octave + Math.floor(total / 7)
    const alt = pitch - midiOf({ letter, octave, alt: 0 })
    if (Math.abs(alt) <= 2) return { letter, octave, alt }
  }
  return spell(pitch, key, spelled)
}
/**
 * An ornament with its auxiliaries as accidental-marks against the letter above or below
 * the note as we spell it: visible when the score shows one, else hidden, so a re-import
 * finds exactly the stored pitches.
 */
function ornamentsXml(e: NoteEvent, spelled: Spelled, report: InterchangeNote[]): string {
  const orn = e.orn
  if (!orn) return ''
  const { letter, octave } = spelled
  const natural = (direction: 1 | -1) => {
    const total = letter + direction
    return midiOf({ letter: (total + 7) % 7, octave: octave + Math.floor(total / 7), alt: 0 })
  }
  let out = `<${ORNAMENT_TAGS[orn.type]}/>`
  if (orn.line) out += '<wavy-line type="start" number="1"/><wavy-line type="stop" number="1"/>'
  for (const [pitch, direction, shown] of [
    [orn.upper, 1, orn.accUpper],
    [orn.lower, -1, orn.accLower],
  ] as const) {
    if (pitch === undefined) continue
    const alter = pitch - natural(direction)
    const name = ACCIDENTAL_NAMES[alter]
    if (!name) {
      report.push({ kind: 'approximated', what: 'ornament auxiliary beyond a double accidental' })
      continue
    }
    out += `<accidental-mark placement="${direction === 1 ? 'above' : 'below'}"${shown === undefined ? ' print-object="no"' : ''}>${name}</accidental-mark>`
  }
  return out
}
function barDirections(
  bar: Bar,
  bpm: number,
  rampFrom: number,
  rampFor: number,
  units: (ticks: number) => number,
): string {
  let out = ''
  if (bpm)
    out += direction(
      `<metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome>`,
      sound(`tempo="${bpm}"`),
    )
  if (bar.ramp) {
    const at = bar.ramp.at
    out += direction(
      `<words>${bar.ramp.bpm < rampFrom ? 'rit.' : 'accel.'}</words></direction-type><direction-type><other-direction>gladoffice:ramp:${bar.ramp.bpm}:${rampFor}${at === undefined ? '' : `:${at}`}</other-direction>`,
      at === undefined ? '' : tag('offset', units(at)),
    )
  }
  if (bar.segno) out += direction('<segno/>', sound('segno="segno"'))
  if (bar.coda) out += direction('<coda/>', sound('coda="coda"'))
  if (bar.jump)
    out += direction(
      tag('words', bar.jump === 'dc' ? 'D.C.' : 'D.S.'),
      sound(bar.jump === 'dc' ? 'dacapo="yes"' : 'dalsegno="segno"'),
    )
  if (bar.fine) out += direction(tag('words', 'Fine'), sound('fine="yes"'))
  if (bar.toCoda) out += direction(tag('words', 'To Coda'), sound('tocoda="coda"'))
  return out
}

/** A transposing part's bars as its player reads them (format-ops.md, Tracks › Written key). */
function partBars(bars: ExportBar[], track: string, transpose: number): ExportBar[] {
  if (!transpose) return bars
  return bars.map((b) => {
    const from = keyInfo(b.key)
    const to = writtenKey(from, transpose)
    const move = (bar: Bar): Bar => ({
      ...bar,
      notes: {
        ...bar.notes,
        [track]: (bar.notes[track] ?? []).map((e) => writtenEvent(e, from, transpose)),
      },
    })
    const chords = b.bar.chords?.map((c) => ({
      ...c,
      symbol: writtenChord(c.symbol, from, transpose),
    }))
    return {
      ...b,
      key: keyName(to),
      bar: { ...move(b.bar), ...(chords ? { chords } : {}) },
      ...(b.endingFrom ? { endingFrom: move(b.endingFrom) } : {}),
    }
  })
}
const transposeXml = (semitones: number) => {
  const octaves = Math.trunc(semitones / 12)
  return `<transpose>${tag('chromatic', semitones % 12)}${octaves ? tag('octave-change', octaves) : ''}</transpose>`
}

export function exportScore(doc: MusicDoc): { text: string; report: InterchangeNote[] } {
  const report = lostMetadata(
    doc.meta,
    // one <rights>: the license, else the licence text
    [
      'title',
      'authors',
      'description',
      'license',
      ...(doc.meta.license ? [] : ['licenseText']),
      'source',
    ],
    'MusicXML',
  )
  const bars = writtenBars(doc, report)
  materialize(doc, bars)
  // each section plays from its own opening tempo again (arrange-tempo.ts, jumpState)
  let sectionAt = 0
  const sectionOf = bars.map((b, i) => (b.sectionStart ? (sectionAt = i) : sectionAt))
  const tempoBars = bars.map((b) => b.bar)
  const sectionBars = (bi: number) => tempoBars.filter((_, i) => sectionOf[i] === sectionOf[bi])
  const tempoAt = (bi: number, at: number) => {
    const s = sectionOf[bi]!
    return writtenTempo(tempoBars.slice(s), tempoBars[s]!.tempo ?? doc.global.bpm, bi - s, at)
  }
  // the default lyric version's language, none when it is not known
  const version = doc.lyrics?.versions[doc.lyrics.default]
  const lyricLang = version && version.lang !== UNKNOWN_LYRIC_LANG ? version.lang : undefined
  if (doc.lyrics && Object.keys(doc.lyrics.versions).length > 1)
    report.push({ kind: 'dropped', what: 'lyric versions other than the default' })
  if (JSON.stringify(doc.master) !== JSON.stringify(defaultMaster()) || doc.seed !== 1)
    report.push({ kind: 'dropped', what: 'synthesizer master settings and random seed' })
  report.push(...lostCurves(doc))
  for (const track of doc.tracks)
    if (
      track.kind === 'notes' &&
      (JSON.stringify(track.instrument.params) !==
        JSON.stringify(defaultParams(track.instrument.preset)) ||
        JSON.stringify(track.mix) !== JSON.stringify(defaultMix()))
    )
      report.push({
        kind: 'dropped',
        part: track.name,
        what: 'synthesizer instrument parameters and mixer settings',
      })
  for (const track of doc.tracks)
    if (bars.some(({ bar }) => bar.notes[track.id]?.some((e) => e.blend)))
      report.push({ kind: 'dropped', part: track.name, what: 'blended chord sound' })
  const scoreBars = bars
  const parts = doc.tracks.map((track, ti) => {
    const transpose = trackTranspose(doc, track.id)
    const bars = partBars(scoreBars, track.id, transpose)
    const strung = tabOf(track)
    const tab = strung && {
      ...tabStaffXml(strung),
      notes: tabNotes(
        bars.map((b) => b.bar),
        track.id,
        // the bars' pitches are the written ones here
        { ...strung, strings: strung.strings.map((p) => p - transpose) },
      ),
    }
    const id = `P${ti + 1}`
    let divisions = 1
    for (const { bar, ticks, timeSig } of bars) {
      divisions = lcm(divisions, denominator(ticks / 48))
      for (const c of bar.chords ?? [])
        divisions = lcm(divisions, denominator(((c.beat - 1) * 4) / timeSig[1]))
      const events = barEvents(doc, bar, track.id, ticks)
      for (const voice of voicesIn(events))
        for (const e of timeVoice(voiceEvents(events, voice))) {
          divisions = lcm(divisions, denominator(e.ticks / 48))
          for (const mark of e.event.pedalAt ?? [])
            divisions = lcm(divisions, denominator(mark.at / 48))
        }
      for (const x of bar.extra ?? [])
        if (x.track === track.id)
          divisions = lcm(divisions, denominator(Math.min(x.at, ticks) / 48))
      for (const t of bar.tempoAt ?? []) divisions = lcm(divisions, denominator(t.at / 48))
      if (bar.ramp?.at) divisions = lcm(divisions, denominator(bar.ramp.at / 48))
    }
    const units = (ticks: number) => Math.round((ticks * divisions) / 48)
    // how each hairpin end is written, from the hairpin before it in time
    const ends = new Map<NoteEvent, EndKind>()
    let opening: NoteEvent | undefined
    for (const { bar, ticks } of bars) {
      const events = barEvents(doc, bar, track.id, ticks)
      const timed = voicesIn(events)
        .flatMap((v) => timeVoice(voiceEvents(events, v)))
        .sort((a, b) => a.start - b.start)
      for (const { event } of timed) {
        if (event.hairpin === 'end')
          ends.set(event, opening?.hairpinText?.dashes ? 'dashes' : 'wedge')
        if (event.hairpin === 'cresc' || event.hairpin === 'dim') opening = event
        else if (event.hairpin === 'end' || event.dyn) opening = undefined
      }
    }
    const own = trackClef(doc, track.id)
    const clefAt = (bi: number) => bars[bi]!.held?.[track.id] ?? (own as TrackClef)
    const measures = bars
      .map(({ bar, key, timeSig, ticks }, bi) => {
        let content = '<attributes>' + (bi === 0 ? tag('divisions', divisions) : '')
        if (bi === 0 || bar.key || key !== bars[bi - 1]!.key) content += keyXml(key, report)
        const spelling = keyInfo(key)
        if (
          bi === 0 ||
          bar.timeSig ||
          JSON.stringify(timeSig) !== JSON.stringify(bars[bi - 1]!.timeSig)
        )
          content += timeXml(timeSig)
        if (bi === 0 && tab) content += tag('staves', 2)
        // the clef, set or chosen; a drum voice's staff writes none (Tracks › Clef)
        if (
          own !== 'percussion' &&
          (bi === 0 || bar.clefs?.[track.id] || clefAt(bi) !== clefAt(bi - 1))
        )
          content += CLEF_XML[clefAt(bi)]
        if (bi === 0 && tab) content += tab.clef + tab.details
        if (bi === 0 && transpose) content += transposeXml(transpose)
        content += '</attributes>'
        if (bi === 0)
          content += direction(`<other-direction print-object="no">${OUR_PART}</other-direction>`)
        content += barDirections(
          bar,
          bar.tempo ??
            (bars[bi]!.sectionStart && (bi === 0 || doc.global.bpm !== tempoAt(bi - 1, Infinity))
              ? doc.global.bpm
              : 0),
          bars.slice(sectionOf[bi], bi + 1).reduce((bpm, b) => b.bar.tempo ?? bpm, doc.global.bpm),
          bar.ramp ? rampBars(sectionBars(bi), bi - sectionOf[bi]!) : 0,
          units,
        )
        for (const t of bar.tempoAt ?? [])
          content += `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${t.bpm}</per-minute></metronome></direction-type>${tag('offset', units(t.at))}${sound(`tempo="${t.bpm}"`)}</direction>`
        if (bar.repeatStart || bar.ending)
          content += `<barline location="left">${bar.ending ? `<ending number="${bar.ending.join(', ')}" type="start"/>` : ''}${bar.repeatStart ? '<repeat direction="forward"/>' : ''}</barline>`
        // Offset harmonies from bar start; they do not advance the MusicXML cursor.
        for (const chord of bar.chords ?? []) {
          const harmony = harmonyXml(chord.symbol)
          content += harmony.replace(
            '</harmony>',
            `${tag('offset', units(((chord.beat - 1) * 192) / timeSig[1]))}</harmony>`,
          )
        }
        // the bar's kept elements, each at its tick, before the score's own marks there so
        // those still win a collision when the export is read again
        const kept = writable(
          (bar.extra ?? []).filter((k) => k.track === track.id).sort((a, b) => a.at - b.at),
          BAR_ROOTS,
          report,
        )
        let next = 0
        const flush = (cursor: number) => {
          let out = ''
          for (; next < kept.length && Math.min(kept[next]!.at, ticks) <= cursor; next++) {
            const back = Math.min(cursor, ticks) - Math.min(kept[next]!.at, ticks)
            const move = tag('duration', units(back))
            out += back
              ? `<backup>${move}</backup>${kept[next]!.xml}<forward>${move}</forward>`
              : kept[next]!.xml
          }
          return out
        }
        const events = barEvents(doc, bar, track.id, ticks)
        const voices = voicesIn(events)
        /** the tablature's staff: the same notes with their strings and frets, without marks */
        let tabbed = ''
        const back = `<backup>${tag('duration', units(ticks))}</backup>`
        for (const [vi, voice] of voices.entries()) {
          if (vi) content += back
          if (tab) tabbed += back
          const ve = voiceEvents(events, voice),
            timed = timeVoice(ve)
          const pairs = new Set<NoteEvent>()
          ve.forEach((e, ei) => {
            if (!e.trem?.pair) return
            const next = ve.slice(ei + 1).find((n) => !n.grace)
            if (next) pairs.add(e).add(next)
          })
          timed.forEach(({ event: e, ticks: duration, start }, ei) => {
            // after the grace notes at that time: a direction before them would go to them
            if (!vi && !e.grace) content += flush(start)
            content += eventDirections(e, voice, ends.get(e), units, () => tempoAt(bi, start))
            const group = tupletGroupAt(ve, ei)
            const pitches = eventPitches(e)
            const keptOnNote = writable(e.extra ?? [], [...NOTE_ROOTS, ...NOTATION_ROOTS], report)
            // a chord pitch's own entry, else the first note's (score-model.md, Kept MusicXML elements)
            const keptOn = (pi: number, roots: string[]) =>
              keptOnNote
                .filter((k) => roots.includes(k.root))
                .filter((k) => Math.max(0, pitches.indexOf(k.pitch ?? -1)) === pi)
                .map((k) => k.xml)
                .join('')
            const incoming =
              ei > 0
                ? ve[ei - 1]
                : bi > 0
                  ? voiceEvents(
                      (bars[bi]!.endingFrom ?? bars[bi - 1]!.bar).notes[track.id] ?? [],
                      voice,
                    ).at(-1)
                  : undefined
            const stopping = incoming ? tiedPitches(incoming) : []
            const starting = tiedPitches(e)
            const notations: string[] = []
            if (group?.first === ei) notations.push('<tuplet type="start"/>')
            if (group?.last === ei) notations.push('<tuplet type="stop"/>')
            const arts = (e.art ?? []).filter((a) => a !== 'fermata')
            if (arts.length)
              notations.push(
                `<articulations>${arts.map((a) => `<${a === 'marcato' ? 'strong-accent' : a}/>`).join('')}</articulations>`,
              )
            if (e.art?.includes('fermata')) notations.push('<fermata/>')
            for (const k of e.slur?.end ?? []) notations.push(`<slur type="stop" number="${k}"/>`)
            for (const k of e.slur?.start ?? [])
              notations.push(`<slur type="start" number="${k}"/>`)
            const main = e.pitch === null ? undefined : noteSpelling(e, e.pitch, spelling)
            const ornaments = main ? ornamentsXml(e, main, report) : ''
            const tremolo = e.trem
              ? `<tremolo type="${e.trem.pair ? 'start' : e.trem.unmeasured ? 'unmeasured' : 'single'}">${e.trem.marks}</tremolo>`
              : pairs.has(e)
                ? `<tremolo type="stop">${
                    ve
                      .slice(0, ei)
                      .reverse()
                      .find((n) => n.trem?.pair)?.trem?.marks ?? 3
                  }</tremolo>`
                : ''
            if (ornaments || tremolo)
              notations.push(`<ornaments>${ornaments}${tremolo}</ornaments>`)
            for (const [pi, pitch] of (pitches.length ? pitches : [null]).entries()) {
              const vel = (pi ? e.chordVel?.[pi - 1] : undefined) ?? e.vel
              content += `<note${vel !== undefined ? ` dynamics="${vel * 100}"` : ''}>`
              const grace = e.grace
                ? `<grace slash="${e.grace === 'acciaccatura' ? 'yes' : 'no'}"/>`
                : ''
              content += grace + keptOn(pi, ['cue'])
              let head = pi ? '<chord/>' : ''
              head +=
                pitch === null
                  ? '<rest/>'
                  : pitchXml(pi ? spell(pitch, spelling, e.spelled) : main!)
              if (!e.grace) head += tag('duration', units(duration))
              const stops = pitch !== null && stopping.includes(pitch)
              const starts = pitch !== null && starting.includes(pitch)
              if (stops) head += '<tie type="stop"/>'
              if (starts) head += '<tie type="start"/>'
              // a two-note tremolo is written at twice its sounding value, 2:1
              const paired = pairs.has(e) && e.dur.base > 1
              let value =
                tag('type', TYPES[Math.log2(paired ? e.dur.base / 2 : e.dur.base)]!) +
                '<dot/>'.repeat(e.dur.dots ?? 0)
              if (paired)
                value +=
                  '<time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification>'
              else if (group && !e.grace)
                value += `<time-modification><actual-notes>${group.tuplet.n}</actual-notes><normal-notes>${group.tuplet.m}</normal-notes><normal-type>${TYPES[Math.log2(group.tuplet.unit)]}</normal-type></time-modification>`
              content += head + tag('voice', voice) + value + (tab ? tag('staff', 1) : '')
              const tied = [
                ...(stops ? ['<tied type="stop"/>'] : []),
                ...(starts ? ['<tied type="start"/>'] : []),
              ]
              if (tab) {
                const on = tab.notes.get(e)?.[pi]
                if (on?.string)
                  tied.push(tag('technical', tag('string', on.string) + tag('fret', on.fret)))
                tabbed += `<note>${grace}${head}${tag('voice', voice + VOICE_NUMBERS.length)}${value}${tag('staff', 2)}${tied.length ? tag('notations', tied.join('')) : ''}</note>`
                if (on?.string) tied.pop()
              }
              const own = [
                ...tied,
                ...(pi ? [] : notations),
                ...(e.arp ? [`<arpeggiate${e.arp === 'down' ? ' direction="down"' : ''}/>`] : []),
                keptOn(pi, NOTATION_ROOTS),
              ].filter(Boolean)
              if (own.length) content += tag('notations', own.join(''))
              if (!pi)
                for (const l of e.lyric ?? []) {
                  // the default lyric version alone, in its language (format-ops.md, Lyric versions)
                  if (l.version !== doc.lyrics?.default) continue
                  content += `<lyric number="${l.verse ?? 1}"><syllabic>${l.syllabic ?? 'single'}</syllabic><text${lyricLang ? ` xml:lang="${lyricLang}"` : ''}>${x(l.text)}</text>${l.extend ? '<extend/>' : ''}</lyric>`
                }
              content += keptOn(pi, ['lyric', 'play', 'listen']) + '</note>'
            }
          })
        }
        content += tabbed + flush(Infinity)
        if (bar.repeatEnd || bar.ending)
          content += `<barline location="right">${bar.ending ? `<ending number="${bar.ending.join(', ')}" type="discontinue"/>` : ''}${bar.repeatEnd ? `<repeat direction="backward" times="${bar.repeatEnd}"/>` : ''}</barline>`
        return `<measure number="${bi + 1}"${bar.partial !== undefined ? ' implicit="yes"' : ''}>${content}</measure>`
      })
      .join('\n')
    return {
      definition: `<score-part id="${id}"><part-name>${x(track.name)}</part-name><score-instrument id="${id}-I1"><instrument-name>${x(track.instrument.preset)}</instrument-name></score-instrument>${DRUM_PRESETS.includes(track.instrument.preset) ? '' : `<midi-instrument id="${id}-I1"><midi-program>${programForPreset(track.instrument.preset) + 1}</midi-program></midi-instrument>`}</score-part>`,
      body: `<part id="${id}">\n${measures}\n</part>`,
    }
  })
  // a grand staff's parts in a brace, so a reader keeps them one (interchange.md, MusicXML)
  const staves = grandStaffParts(doc.tracks)
  const partList = parts
    .map(({ definition }, i) => {
      const [before, own, after] = [staves[i - 1], staves[i], staves[i + 1]]
      return (
        (own !== before && own === after
          ? '<part-group type="start" number="1"><group-symbol>brace</group-symbol></part-group>'
          : '') +
        definition +
        (own === before && own !== after ? '<part-group type="stop" number="1"/>' : '')
      )
    })
    .join('')
  const body = parts.map((p) => p.body).join('\n')
  // a kept link or bookmark names its target in XLink, whose prefix must be declared
  const xlink = / xlink:/.test(body) ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : ''
  const text = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"${xlink}><work><work-title>${x(doc.meta.title)}</work-title></work>${identificationXml(doc.meta)}<part-list>${partList}</part-list>\n${body}\n</score-partwise>\n`
  return { text, report }
}
