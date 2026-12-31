// SPDX-License-Identifier: Apache-2.0
/**
 * ABC 2.1 export (docs/spec/music.md, Interchange › ABC): one tune, every track a voice
 * (auto tracks written out as their arranged notes, as the MusicXML export does),
 * sections as parts; what ABC cannot say is listed in the report.
 */
import {
  DRUM_PRESETS,
  barEvents,
  eventPitches,
  defaultMaster,
  defaultMix,
  defaultParams,
  sectionContexts,
  tiedPitches,
  timeVoice,
  tupletGroupAt,
  voiceEvents,
  voicesIn,
  type Bar,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type TimeSig,
  type Track,
} from '../model'
import { ornamentNeighbor, parseKey, spell, type KeyInfo } from '../theory'
import { heldClefs } from '../clefs'
import { trackClef } from '../tracks'
import { lengthText, LETTERS } from './abc-keys'
import { authorNames } from '@gladoffice/gladformat/metadata'
import { drumKeyForPreset, presetForProgram, programForPreset } from './gm'
import { materialize, type ExportBar } from './musicxml-export'
import { lostCurves, lostMetadata, lostTabs, type InterchangeNote } from './report'

const UNIT = 24 // L:1/8 in ticks
const BARS_PER_LINE = 4
const ACCIDENTALS: Record<number, string> = { [-2]: '__', [-1]: '_', 0: '=', 1: '^', 2: '^^' }
const ORNAMENTS: Record<NonNullable<NoteEvent['orn']>['type'], string> = {
  trill: 'trill',
  turn: 'turn',
  delayedTurn: 'turn',
  invertedTurn: 'invertedturn',
  delayedInvertedTurn: 'invertedturn',
  mordent: 'lowermordent',
  invertedMordent: 'uppermordent',
}
/** The dynamics ABC 2.1 names; ours beyond them are written the same way and reported. */
const ABC_DYNAMICS = new Set([
  'pppp',
  'ppp',
  'pp',
  'p',
  'mp',
  'mf',
  'f',
  'ff',
  'fff',
  'ffff',
  'sfz',
])

interface Part {
  section: Section
  label: string
  bars: ExportBar[]
}

/** The written bars of each section: auto tracks from the section's first pass in the form. */
function partsOf(doc: MusicDoc, report: InterchangeNote[]): Part[] {
  const occurrences = doc.form.map((id) => {
    const section = doc.sections.find((s) => s.id === id)!
    const contexts = sectionContexts(doc, section)
    return section.bars.map((bar, i) => ({ bar: structuredClone(bar), ...contexts[i]! }))
  })
  materialize(doc, occurrences.flat())
  const auto = doc.tracks.filter((t) => t.kind === 'auto')
  // an auto drum's hits at its General MIDI key, so `%%MIDI channel 10` reads back as it
  for (const track of auto) {
    const key = DRUM_PRESETS.includes(track.instrument.preset)
      ? drumKeyForPreset(track.instrument.preset)
      : undefined
    if (key === undefined) continue
    for (const entry of occurrences.flat())
      entry.bar.notes[track.id] = (entry.bar.notes[track.id] ?? []).map(
        ({ chord: _chord, ...event }) => (event.pitch === null ? event : { ...event, pitch: key }),
      )
  }
  const letters = new Set<string>()
  const singleLetter = (s: Section) => (/^[a-z]$/i.test(s.id) ? s.id.toUpperCase() : undefined)
  for (const s of doc.sections) {
    const l = singleLetter(s)
    if (l && !letters.has(l)) letters.add(l)
  }
  const taken = new Set<string>()
  return doc.sections.map((section) => {
    let label = singleLetter(section)
    if (!label || taken.has(label))
      label = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(
        (l) => !taken.has(l) && (!letters.has(l) || l === label),
      )
    if (!label) throw new Error('ABC: more than 26 sections')
    taken.add(label)
    const passes = doc.form.flatMap((id, i) => (id === section.id ? [occurrences[i]!] : []))
    let bars: ExportBar[]
    if (passes.length) {
      bars = passes[0]!
      for (const track of auto)
        if (
          passes.some((p) =>
            p.some(
              (b, i) =>
                JSON.stringify(b.bar.notes[track.id]) !==
                JSON.stringify(bars[i]!.bar.notes[track.id]),
            ),
          )
        )
          report.push({
            kind: 'approximated',
            part: track.name,
            what: `auto track notes of section ${section.name || section.id} written from its first pass`,
          })
    } else {
      const contexts = sectionContexts(doc, section)
      bars = section.bars.map((bar, i) => ({ bar: structuredClone(bar), ...contexts[i]! }))
    }
    return { section, label, bars }
  })
}

/** A key of ours as ABC writes it: "D", "Bm". */
const keyText = (key: string) => {
  const info = parseKey(key)
  return info ? `${info.tonic}${info.mode === 'minor' ? 'm' : ''}` : 'C'
}
const compound = (t: TimeSig) => t[1] === 8 && t[0] % 3 === 0 && t[0] > 3
const DEFAULT_Q: Record<number, number> = { 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }

interface Slurs {
  opens: Map<NoteEvent, number>
  closes: Map<NoteEvent, number>
}

/** Slurs ABC can write: nested or apart in one voice (ABC 2.1 §4.11); others are reported. */
function slurPlan(track: Track, doc: MusicDoc, parts: Part[], report: InterchangeNote[]): Slurs {
  const plan: Slurs = { opens: new Map(), closes: new Map() }
  const byVoice = new Map<number, NoteEvent[]>()
  for (const part of parts)
    for (const b of part.bars) {
      const events = barEvents(doc, b.bar, track.id, b.ticks)
      for (const v of voicesIn(events))
        byVoice.set(v, [
          ...(byVoice.get(v) ?? []),
          ...voiceEvents(events, v).filter((e) => !e.grace),
        ])
    }
  let dropped = false
  for (const events of byVoice.values()) {
    const open = new Map<number, number>()
    const intervals: [number, number][] = []
    events.forEach((e, i) => {
      for (const k of e.slur?.end ?? []) {
        const start = open.get(k)
        if (start !== undefined) {
          intervals.push([start, i])
          open.delete(k)
        } else dropped = true
      }
      for (const k of e.slur?.start ?? []) open.set(k, i)
    })
    if (open.size) dropped = true
    intervals.sort((a, b) => a[0] - b[0] || b[1] - a[1])
    const stack: [number, number][] = []
    for (const [s, e] of intervals) {
      while (stack.length && stack.at(-1)![1] < s) stack.pop()
      const top = stack.at(-1)
      if (s === e || (top && (e > top[1] || s === top[1]))) {
        dropped = true
        continue
      }
      stack.push([s, e])
      plan.opens.set(events[s]!, (plan.opens.get(events[s]!) ?? 0) + 1)
      plan.closes.set(events[e]!, (plan.closes.get(events[e]!) ?? 0) + 1)
    }
  }
  if (dropped)
    report.push({
      kind: 'dropped',
      part: track.name,
      what: 'slurs ABC cannot write (overlapping, chained on one note, across voices or unclosed)',
    })
  return plan
}

export function exportAbcText(doc: MusicDoc): { text: string; report: InterchangeNote[] } {
  const report = lostMetadata(doc.meta, ['title', 'authors'], 'ABC')
  if (doc.meta.authors?.some((a) => a.role !== 'composer'))
    report.push({
      kind: 'dropped',
      what: 'song authors other than composers are not represented in ABC',
    })
  report.push(...lostCurves(doc), ...lostTabs(doc))
  const lost = (
    part: string | undefined,
    what: string,
    kind: InterchangeNote['kind'] = 'dropped',
  ) => {
    if (!report.some((r) => r.part === part && r.what === what))
      report.push({ kind, ...(part ? { part } : {}), what })
  }
  const parts = partsOf(doc, report)
  if (JSON.stringify(doc.master) !== JSON.stringify(defaultMaster()) || doc.seed !== 1)
    lost(undefined, 'synthesizer master settings and random seed')
  const tracks = doc.tracks
  for (const track of tracks) {
    if (track.kind === 'auto') lost(track.name, 'auto track written out as notes', 'approximated')
    if (
      JSON.stringify(track.instrument.params) !==
        JSON.stringify(defaultParams(track.instrument.preset)) ||
      JSON.stringify(track.mix) !== JSON.stringify(defaultMix())
    )
      lost(track.name, 'synthesizer instrument parameters and mixer settings')
    const drum = DRUM_PRESETS.includes(track.instrument.preset)
    if (
      !drum &&
      presetForProgram(programForPreset(track.instrument.preset), 0) !== track.instrument.preset
    )
      lost(
        track.name,
        `instrument written as General MIDI program ${programForPreset(track.instrument.preset) + 1}`,
        'approximated',
      )
    if (drum) lost(track.name, 'drum sound written as the MIDI percussion channel', 'approximated')
  }
  const single =
    doc.sections.length === 1 && doc.form.length === 1 && doc.form[0] === doc.sections[0]!.id
  const plainParts = single && doc.sections[0]!.id === 'score'
  const head = [
    'X:1',
    `T:${oneLine(doc.meta.title)}`,
    // one C: line a composer (interchange.md, Song metadata)
    ...authorNames(doc.meta, 'composer').map((name) => `C:${oneLine(name)}`),
    `M:${doc.global.timeSig[0]}/${doc.global.timeSig[1]}`,
    'L:1/8',
    `Q:1/4=${doc.global.bpm}`,
    ...(plainParts
      ? []
      : [`P:${doc.form.map((id) => parts.find((p) => p.section.id === id)!.label).join('')}`]),
    ...tracks.map((t) => {
      // the clef, set or chosen; treble is ABC's default (docs/spec/music.md, Tracks › Clef)
      // ABC writes the notes as they sound
      const clef = trackClef(doc, t.id, 0)
      const written = clef === 'treble' || clef === 'percussion' ? '' : ` clef=${clef}`
      return `V:${t.id} name="${t.name.replace(/"/g, "'")}"${written}`
    }),
    `K:${keyText(doc.global.key)}`,
  ]
  const body: string[] = []
  const slurs = new Map(tracks.map((t) => [t, slurPlan(t, doc, parts, report)]))
  const clefs = heldClefs(doc)
  const state = new Map(
    tracks.map((t) => [
      t,
      {
        clef: trackClef(doc, t.id, 0),
        key: doc.global.key,
        meter: doc.global.timeSig,
        started: false,
        tied: new Map<string, number>(),
      },
    ]),
  )
  let tempo = doc.global.bpm
  /** the key written last, in any voice: abcjs takes it on into the next `V:` */
  let lastKey = doc.global.key
  const withLyrics = new Set(
    tracks.filter((t) =>
      parts.some((p) =>
        p.bars.some((b) => (b.bar.notes[t.id] ?? []).some((e) => e.lyric && !e.voice)),
      ),
    ),
  )
  parts.forEach((part, pi) => {
    if (!plainParts) {
      body.push(`P:${part.label}`)
      if (part.section.name && part.section.name !== part.label)
        body.push(`T:${oneLine(part.section.name)}`)
    }
    const lastPart = pi === parts.length - 1
    tracks.forEach((track, ti) => {
      const st = state.get(track)!
      body.push(`V:${track.id}`)
      if (!st.started) {
        st.started = true
        body.push(
          DRUM_PRESETS.includes(track.instrument.preset)
            ? '%%MIDI channel 10'
            : `%%MIDI program ${programForPreset(track.instrument.preset)}`,
        )
      }
      // each section starts from the global key, meter and tempo (docs/spec/music.md)
      let sectionTempo = doc.global.bpm
      let ramp: { at: number; bpm: number } | undefined
      for (let line = 0, end: number; line < part.bars.length; line = end) {
        // a new key starts a line: inside one, abcjs plays the overlays after it in the old key
        const sameKey = (b: number) => part.bars[b]?.key === part.bars[line]!.key
        for (end = line + 1; end < line + BARS_PER_LINE && sameKey(end);) end++
        const lineBars = part.bars.slice(line, end)
        let text = ''
        const lyricEvents: { event: NoteEvent; bar: number }[] = []
        lineBars.forEach((entry, k) => {
          const b = line + k
          const bar = entry.bar
          const prev = b > 0 ? part.bars[b - 1]!.bar : undefined
          text += opening(prev, bar)
          if (entry.key !== st.key || entry.key !== lastKey) {
            text += `[K:${keyText(entry.key)}]`
            st.key = lastKey = entry.key
          }
          const clef = clefs.get(part.section.bars[b]!)!.held[track.id]
          if (clef && clef !== st.clef && st.clef !== 'percussion') {
            text += `[K:clef=${clef}]`
            st.clef = clef
          }
          if (JSON.stringify(entry.timeSig) !== JSON.stringify(st.meter)) {
            text += `[M:${entry.timeSig[0]}/${entry.timeSig[1]}]`
            st.meter = entry.timeSig
          }
          const first = ti === 0
          let barTempo: number | undefined
          if (first) {
            // a bar's own tempo starts at its downbeat and ends the ramp, as playback does
            const target = bar.tempo ?? (ramp && ramp.at === b ? ramp.bpm : sectionTempo)
            if (ramp && ramp.at === b) ramp = undefined
            if (bar.tempo !== undefined) sectionTempo = bar.tempo
            if (target !== tempo) barTempo = target
            if (bar.ramp) {
              lost(undefined, 'tempo ramp written as a tempo change at its end', 'approximated')
              ramp = { at: Math.min(part.bars.length, b + bar.ramp.bars), bpm: bar.ramp.bpm }
              sectionTempo = bar.ramp.bpm
              if (ramp.at >= part.bars.length) ramp = undefined
            }
          }
          if (barTempo !== undefined) {
            text += `[Q:1/4=${barTempo}]`
            tempo = barTempo
          }
          const info = parseKey(entry.key) ?? parseKey('C major')!
          const events = barEvents(doc, bar, track.id, entry.ticks)
          const voices = voicesIn(events)
          const layers: string[] = []
          const acc = new Map<string, number>()
          for (const voice of voices) {
            const ve = voiceEvents(events, voice)
            const timed = timeVoice(ve)
            // our reader carries an accidental on into the bar's next overlay, other programs
            // may not: what an earlier voice altered is unknown, so its next note writes its own
            for (const where of acc.keys()) acc.set(where, NaN)
            const tokens: string[] = []
            if (voice > 1 && ve.some((e) => e.lyric)) lost(track.name, 'lyrics of a second voice')
            // chord symbols at onsets of this voice, else on spacers (below)
            const chordAt = new Map<number, string>()
            if (first && voice === 1)
              for (const c of bar.chords ?? [])
                chordAt.set(((c.beat - 1) * 192) / entry.timeSig[1], c.symbol)
            const onsets = new Set(
              timed.filter((t) => !t.event.grace).map((t) => Math.round(t.start)),
            )
            const spacer = [...chordAt.keys()].some((at) => !onsets.has(at))
            const tempos = first && voice === 1 ? [...(bar.tempoAt ?? [])] : []
            let grace: NoteEvent[] = []
            timed.forEach((t, ei) => {
              const e = t.event
              if (e.grace) {
                grace.push(e)
                return
              }
              let token = ''
              while (tempos.length && tempos[0]!.at <= Math.round(t.start) + 1e-6) {
                const mark = tempos.shift()!
                if (mark.at < Math.round(t.start))
                  lost(undefined, 'mid-bar tempo change moved to the next note', 'approximated')
                token += `[Q:1/4=${mark.bpm}]`
                tempo = mark.bpm
              }
              const group = tupletGroupAt(ve, ei)
              if (group && group.first === ei) {
                const r = ve.slice(group.first, group.last + 1).filter((g) => !g.grace).length
                const { n, m } = group.tuplet
                const q = DEFAULT_Q[n] ?? (compound(entry.timeSig) ? 3 : 2)
                token += m === q && r === n ? `(${n}` : `(${n}:${m}:${r}`
              }
              token += '('.repeat(slurs.get(track)!.opens.get(e) ?? 0)
              if (grace.length) {
                token += graceText(grace, track, info, acc, st.tied, lost)
                grace = []
              }
              if (!spacer && chordAt.has(Math.round(t.start)))
                token += `"${chordAt.get(Math.round(t.start))}"`
              if (first && voice === 1 && ei === timed.findIndex((x) => !x.event.grace)) {
                if (bar.segno) token += '!segno!'
                if (bar.coda) token += '!coda!'
              }
              token += decorations(e, ve, ei, track, info, lost)
              token += noteText(e, info, acc, st.tied)
              token += lengthText(written(e) / UNIT)
              if (e.pitch !== null && tiedPitches(e).length === eventPitches(e).length && e.tie)
                token += '-'
              token += ')'.repeat(slurs.get(track)!.closes.get(e) ?? 0)
              tokens.push(token)
              st.tied = tiedSpelling(e, info, acc)
              if (voice === 1 && e.pitch !== null) lyricEvents.push({ event: e, bar: b })
            })
            if (grace.length) tokens.push(graceText(grace, track, info, acc, st.tied, lost))
            for (const mark of tempos) {
              lost(undefined, 'mid-bar tempo change moved to the next note', 'approximated')
              tokens.push(`[Q:1/4=${mark.bpm}]`)
              tempo = mark.bpm
            }
            layers.push(tokens.join(' '))
            if (spacer) {
              // chord symbols between notes ride on a layer of invisible rests
              const points = [...new Set([0, ...chordAt.keys(), entry.ticks])].sort((a, c) => a - c)
              const xs: string[] = []
              for (let p = 0; p < points.length - 1; p++) {
                const at = points[p]!
                const len = points[p + 1]! - at
                if (len <= 0) continue
                xs.push(
                  `${chordAt.has(at) ? `"${chordAt.get(at)}"` : ''}x${lengthText(len / UNIT)}`,
                )
              }
              layers.push(xs.join(' '))
            }
          }
          if (first && bar.tempoAt?.length) sectionTempo = bar.tempoAt.at(-1)!.bpm
          text += layers.join(' & ')
          if (ti === 0) {
            if (bar.jump) text += bar.jump === 'dc' ? ' !D.C.!' : ' !D.S.!'
            if (bar.fine) text += ' !fine!'
            if (bar.toCoda) text += ' !dacoda!'
          }
          const next = part.bars[b + 1]?.bar
          text += next ? ' ' + between(bar, next) + ' ' : ' ' + ending(bar, lastPart)
        })
        body.push(text.trim())
        if (doc.lyrics && withLyrics.has(track)) {
          for (const [id, { lang }] of Object.entries(doc.lyrics.versions)) {
            const shown = id === doc.lyrics.default
            body.push(`%gladoffice-lyrics ${id} ${lang}${shown ? ' default' : ''}`)
            // another program would stack every translation under the notes as one more verse
            for (const line of lyricLines(lyricEvents, track, id, lost))
              body.push(shown ? line : '%' + line)
          }
        }
      }
    })
  })
  return { text: [...head, ...body].join('\n') + '\n', report }
}

/** a field's text: a bare `%` would start a comment */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().replaceAll('%', '\\%')

/** Written ticks of an event (its notated value; tuplet members as written). */
function written(e: NoteEvent): number {
  const plain = 192 / e.dur.base
  return e.dur.dots === 2 ? (plain * 7) / 4 : e.dur.dots ? (plain * 3) / 2 : plain
}

const repeatEndText = (n: number) => `${':'.repeat(n - 1)}|`
const endingText = (numbers: number[]) => numbers.join(',')

/** The bar line before a section's first bar. */
function opening(prev: Bar | undefined, bar: Bar): string {
  if (prev) return ''
  let out = ''
  if (bar.repeatStart) out += '|:'
  if (bar.ending) out += `[${endingText(bar.ending)} `
  return out
}
/** The bar line between two bars of a section, with the next bar's repeat and ending. */
function between(bar: Bar, next: Bar): string {
  let line: string
  const voltaEnds = !!bar.ending && JSON.stringify(bar.ending) !== JSON.stringify(next.ending)
  if (bar.repeatEnd && next.repeatStart) line = `${repeatEndText(bar.repeatEnd)}:`
  else if (bar.repeatEnd) line = repeatEndText(bar.repeatEnd)
  else if (next.repeatStart) line = '|:'
  else if (voltaEnds && !next.ending) line = '||'
  else line = '|'
  const starts =
    next.ending &&
    (JSON.stringify(next.ending) !== JSON.stringify(bar.ending) ||
      !!bar.repeatEnd ||
      !!next.repeatStart)
  return starts ? `${line}${endingText(next.ending!)}` : line
}
function ending(bar: Bar, last: boolean): string {
  if (bar.repeatEnd) return repeatEndText(bar.repeatEnd)
  return last ? '|]' : '||'
}

/** A pitch as ABC spells it in the key, with an accidental when the bar's state needs one. */
function pitchText(
  p: number,
  info: KeyInfo,
  acc: Map<string, number>,
  tied: Map<string, number>,
  written?: string[],
): string {
  const s = spell(p, info, written)
  const where = `${s.letter}:${s.octave}`
  // an accidental holds in its octave as we read it, in every octave by ABC 2.1's default
  const anyOctave = `${s.letter}`
  const signature = signatureAlt(info, s.letter)
  const differs = [where, anyOctave].some((held) => s.alt !== (acc.get(held) ?? signature))
  let out = ''
  // a tie into this letter and octave would carry another pitch: write the accidental
  if (differs || (tied.has(where) && tied.get(where) !== p && !acc.has(where))) {
    out += ACCIDENTALS[s.alt]
    acc.set(where, s.alt)
    acc.set(anyOctave, s.alt)
  }
  const letter = LETTERS[s.letter]!
  if (s.octave >= 5) out += letter.toLowerCase() + "'".repeat(s.octave - 5)
  else out += letter + ','.repeat(4 - s.octave)
  return out
}
/** The key signature's alteration of a letter 0-6. */
function signatureAlt(info: KeyInfo, letter: number): number {
  const name = info.scale.find((n) => LETTERS.indexOf(n[0]!) === letter)
  return name ? (name.match(/#/g)?.length ?? 0) - (name.match(/b/g)?.length ?? 0) : 0
}
function noteText(
  e: NoteEvent,
  info: KeyInfo,
  acc: Map<string, number>,
  tied: Map<string, number>,
): string {
  if (e.pitch === null) return 'z'
  const pitches = [e.pitch, ...(e.chord ?? [])]
  if (pitches.length === 1) return pitchText(e.pitch, info, acc, tied, e.spelled)
  const tiedHere = tiedPitches(e)
  const partial = tiedHere.length < pitches.length ? tiedHere : []
  return `[${pitches.map((p) => pitchText(p, info, acc, tied, e.spelled) + (partial.includes(p) ? '-' : '')).join('')}]`
}
/** What the importer's tie rule will carry into the next note (letter and octave → pitch). */
function tiedSpelling(e: NoteEvent, info: KeyInfo, acc: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of tiedPitches(e)) {
    for (let letter = 0; letter < 7; letter++)
      for (const alt of [-2, -1, 0, 1, 2]) {
        const natural = p - alt
        if (((natural % 12) + 12) % 12 !== [0, 2, 4, 5, 7, 9, 11][letter]) continue
        const octave = Math.floor(natural / 12) - 1
        const where = `${letter}:${octave}`
        const held = acc.get(where) ?? signatureAlt(info, letter)
        // an unknown one may be this one: one accidental too many is right, one too few is not
        if (held === alt || Number.isNaN(held)) out.set(where, p)
      }
  }
  return out
}
type Lost = (part: string | undefined, what: string, kind?: InterchangeNote['kind']) => void

function dynamicText({ dyn }: NoteEvent, track: Track, lost: Lost): string {
  if (!dyn) return ''
  if (!ABC_DYNAMICS.has(dyn))
    lost(track.name, `dynamic ${dyn} is not an ABC 2.1 decoration`, 'approximated')
  return `!${dyn}!`
}

const ARTICULATION_TEXT = {
  staccato: '.',
  accent: '!accent!',
  tenuto: '!tenuto!',
  fermata: '!fermata!',
  staccatissimo: '!wedge!',
  marcato: '!marcato!',
}
const articulationText = ({ art }: NoteEvent) =>
  (art ?? []).map((a) => ARTICULATION_TEXT[a]).join('')

function graceText(
  grace: NoteEvent[],
  track: Track,
  info: KeyInfo,
  acc: Map<string, number>,
  tied: Map<string, number>,
  lost: Lost,
): string {
  let out = ''
  let i = 0
  while (i < grace.length) {
    const kind = grace[i]!.grace
    let group = ''
    while (i < grace.length && grace[i]!.grace === kind) {
      const g = grace[i++]!
      group += dynamicText(g, track, lost) + articulationText(g)
      group += noteText({ ...g, tie: undefined }, info, acc, tied) + lengthText(written(g) / UNIT)
    }
    out += `{${kind === 'acciaccatura' ? '/' : ''}${group}}`
  }
  return out
}

/** Annotations and decorations before a note (ABC 2.1 §4.14, §4.19). */
function decorations(
  e: NoteEvent,
  ve: NoteEvent[],
  ei: number,
  track: Track,
  info: KeyInfo,
  lost: Lost,
): string {
  let out = ''
  const quote = (text: string) => `"^${text.replace(/"/g, "'")}"`
  for (const w of e.words ?? []) out += quote(w)
  if (e.tech) out += quote(e.tech === 'pizz' ? 'pizz.' : 'arco')
  if (e.rehearsal !== undefined) {
    out += quote(e.rehearsal)
    lost(track.name, 'rehearsal mark written as text', 'approximated')
  }
  out += dynamicText(e, track, lost)
  if (e.hairpin === 'end') {
    // closes the hairpin that is open in this voice
    const opener = ve
      .slice(0, ei)
      .reverse()
      .find((x) => x.hairpin)
    out += opener?.hairpin === 'dim' ? '!>)!' : '!<)!'
  } else if (e.hairpin) out += e.hairpin === 'cresc' ? '!<(!' : '!>(!'
  if (e.hairpinText) lost(track.name, 'text crescendo written as a hairpin', 'approximated')
  if (e.pedal) out += { down: '!ped!', up: '!ped-up!', change: '!ped-up!!ped!' }[e.pedal]
  if (e.pedalAt) lost(track.name, 'pedal mark inside a note')
  out += articulationText(e)
  if (e.orn && e.pitch !== null) {
    const name = ORNAMENTS[e.orn.type]
    out += e.orn.line ? `!${name}(!!${name})!` : `!${name}!`
    if (e.orn.type.startsWith('delayed'))
      lost(track.name, 'delayed turn written as a turn', 'approximated')
    const upper = ornamentNeighbor(e.pitch, 1, info, undefined, e.spelled)
    const lower = ornamentNeighbor(e.pitch, -1, info, undefined, e.spelled)
    if (
      (e.orn.upper !== undefined && e.orn.upper !== upper) ||
      (e.orn.lower !== undefined && e.orn.lower !== lower) ||
      e.orn.accUpper !== undefined ||
      e.orn.accLower !== undefined
    )
      lost(track.name, 'ornament accidental')
  }
  if (e.arp) {
    out += '!arpeggio!'
    if (e.arp === 'down')
      lost(track.name, 'downward arpeggio written as an arpeggio', 'approximated')
  }
  if (e.trem) lost(track.name, 'tremolo')
  if (e.ottava) lost(track.name, 'octave line')
  if (e.vel !== undefined) lost(track.name, 'note velocities')
  if (e.chordVel) lost(track.name, 'chord velocities')
  if (e.soundLevel !== undefined) lost(track.name, 'dynamic levels heard and not printed')
  if (e.blend) lost(track.name, 'blended chord sound')
  return out
}

/** The w: lines of one music line: one per verse (ABC 2.1 §5.1); empty keeps alignment. */
function lyricLines(
  events: { event: NoteEvent; bar: number }[],
  track: Track,
  version: string,
  lost: Lost,
): string[] {
  const verses = events.flatMap(({ event }) =>
    (event.lyric ?? []).filter((l) => l.version === version).map((l) => l.verse ?? 1),
  )
  const lines: string[] = []
  for (let verse = 1; verse <= Math.max(1, ...verses); verse++) {
    const tokens: string[] = []
    let extend = false
    let held = true
    for (const { event } of events) {
      const lyric = event.lyric?.find((l) => l.version === version && (l.verse ?? 1) === verse)
      if (!lyric) {
        tokens.push(extend ? '_' : '*')
        held = true
        continue
      }
      if (extend && !held) lost(track.name, 'melisma line over no note', 'approximated')
      const joined = lyric.syllabic === 'begin' || lyric.syllabic === 'middle'
      tokens.push(
        lyric.text
          .replace(/[_*|~]/g, ' ')
          .replace(/[-%]/g, '\\$&')
          .replace(/\s/g, '~') + (joined ? '-' : ''),
      )
      extend = !!lyric.extend
      held = false
    }
    if (extend && !held) lost(track.name, 'melisma line over no note', 'approximated')
    while (tokens.at(-1) === '*') tokens.pop()
    lines.push(`w:${tokens.join(' ')}`)
  }
  return lines
}
