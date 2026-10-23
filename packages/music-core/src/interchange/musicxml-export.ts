// SPDX-License-Identifier: Apache-2.0
/** MusicXML 4.0 serialization; generated accompaniment is materialized from arrange(). */
import { arrange } from '../arrange'
import {
  DRUM_PRESETS,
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
} from '../model'
import { programForPreset } from './gm'
import type { InterchangeNote } from './report'
import { escapeXml as x } from './musicxml-xml'
import { fragments, TYPES } from './musicxml-notes'
import { MAJOR_KEYS, MINOR_KEYS } from './musicxml-directions'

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
function pitchXml(midi: number): string {
  const steps = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B']
  const sharp = [1, 3, 6, 8, 10].includes(midi % 12)
  return `<pitch><step>${steps[midi % 12]}</step>${sharp ? '<alter>1</alter>' : ''}<octave>${Math.floor(midi / 12) - 1}</octave></pitch>`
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

interface ExportBar {
  bar: Bar
  key: string
  timeSig: TimeSig
  ticks: number
}
function writtenBars(doc: MusicDoc, report: InterchangeNote[]): ExportBar[] {
  if (doc.sections.length !== 1 || doc.form.length !== 1 || doc.form[0] !== doc.sections[0]?.id)
    report.push({
      kind: 'approximated',
      what: 'section/form structure written in form order without section identities',
    })
  return doc.form.flatMap((id) => {
    const section = doc.sections.find((s) => s.id === id)
    if (!section) throw new Error(`MusicXML: missing section ${id}`)
    const contexts = sectionContexts(doc, section)
    return section.bars.map((bar, i) => ({ bar: structuredClone(bar), ...contexts[i]! }))
  })
}
/** Materialize one written occurrence at a time so repeats remain written for notes tracks. */
function materialize(doc: MusicDoc, bars: ExportBar[]): void {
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
function eventDirections(e: NoteEvent, voice: number): string {
  let out = ''
  const v = tag('voice', voice)
  if (e.dyn) out += direction(`<dynamics><${e.dyn}/></dynamics>`, v)
  if (e.hairpin)
    out += direction(
      `<wedge type="${{ cresc: 'crescendo', dim: 'diminuendo', end: 'stop' }[e.hairpin]}"/>`,
      v,
    )
  if (e.pedal)
    out += direction(
      `<pedal type="${{ down: 'start', up: 'stop', change: 'change' }[e.pedal]}"/>`,
      v,
    )
  return out
}
function barDirections(bar: Bar, bpm: number, rampFrom: number): string {
  let out = ''
  if (bpm)
    out += direction(
      `<metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome>`,
      sound(`tempo="${bpm}"`),
    )
  if (bar.ramp)
    out += direction(
      `<words>${bar.ramp.bpm < rampFrom ? 'rit.' : 'accel.'}</words></direction-type><direction-type><other-direction>gladoffice:ramp:${bar.ramp.bpm}:${bar.ramp.bars}</other-direction>`,
    )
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

export function exportScore(doc: MusicDoc): { text: string; report: InterchangeNote[] } {
  const report: InterchangeNote[] = []
  const bars = writtenBars(doc, report)
  materialize(doc, bars)
  if (JSON.stringify(doc.master) !== JSON.stringify(defaultMaster()) || doc.seed !== 1)
    report.push({ kind: 'dropped', what: 'synthesizer master settings and random seed' })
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
  const parts = doc.tracks.map((track, ti) => {
    const id = `P${ti + 1}`
    let divisions = 1
    for (const { bar, ticks, timeSig } of bars) {
      divisions = lcm(divisions, denominator(ticks / 48))
      for (const c of bar.chords ?? [])
        divisions = lcm(divisions, denominator(((c.beat - 1) * 4) / timeSig[1]))
      const events = barEvents(doc, bar, track.id, ticks)
      for (const voice of voicesIn(events))
        for (const e of timeVoice(voiceEvents(events, voice)))
          divisions = lcm(divisions, denominator(e.ticks / 48))
    }
    const units = (ticks: number) => Math.round((ticks * divisions) / 48)
    const measures = bars
      .map(({ bar, key, timeSig, ticks }, bi) => {
        let content = '<attributes>' + (bi === 0 ? tag('divisions', divisions) : '')
        if (bi === 0 || bar.key || key !== bars[bi - 1]!.key) content += keyXml(key, report)
        if (
          bi === 0 ||
          bar.timeSig ||
          JSON.stringify(timeSig) !== JSON.stringify(bars[bi - 1]!.timeSig)
        )
          content += timeXml(timeSig)
        content += '</attributes>'
        content += barDirections(
          bar,
          bi === 0 ? doc.global.bpm : (bar.tempo ?? 0),
          bars.slice(0, bi + 1).reduce((bpm, b) => b.bar.tempo ?? bpm, doc.global.bpm),
        )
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
        const events = barEvents(doc, bar, track.id, ticks)
        const voices = voicesIn(events)
        for (const [vi, voice] of voices.entries()) {
          if (vi) content += `<backup>${tag('duration', units(ticks))}</backup>`
          const ve = voiceEvents(events, voice),
            timed = timeVoice(ve)
          timed.forEach(({ event: e, ticks: duration }, ei) => {
            content += eventDirections(e, voice)
            const group = tupletGroupAt(ve, ei)
            const pitches = eventPitches(e)
            const incoming =
              ei > 0
                ? ve[ei - 1]
                : bi > 0
                  ? voiceEvents(bars[bi - 1]!.bar.notes[track.id] ?? [], voice).at(-1)
                  : undefined
            const stopping = incoming ? tiedPitches(incoming) : []
            const starting = tiedPitches(e)
            const notations: string[] = []
            if (group?.first === ei) notations.push('<tuplet type="start"/>')
            if (group?.last === ei) notations.push('<tuplet type="stop"/>')
            const arts = (e.art ?? []).filter((a) => a !== 'fermata')
            if (arts.length)
              notations.push(
                `<articulations>${arts.map((a) => `<${a}/>`).join('')}</articulations>`,
              )
            if (e.art?.includes('fermata')) notations.push('<fermata/>')
            for (const [pi, pitch] of (pitches.length ? pitches : [null]).entries()) {
              content += `<note${e.vel !== undefined ? ` dynamics="${e.vel * 100}"` : ''}>`
              if (e.grace)
                content += `<grace slash="${e.grace === 'acciaccatura' ? 'yes' : 'no'}"/>`
              if (pi) content += '<chord/>'
              content += pitch === null ? '<rest/>' : pitchXml(pitch)
              if (!e.grace) content += tag('duration', units(duration))
              const stops = pitch !== null && stopping.includes(pitch)
              const starts = pitch !== null && starting.includes(pitch)
              if (stops) content += '<tie type="stop"/>'
              if (starts) content += '<tie type="start"/>'
              content +=
                tag('voice', voice) +
                tag('type', TYPES[Math.log2(e.dur.base)]!) +
                '<dot/>'.repeat(e.dur.dots ?? 0)
              if (group && !e.grace)
                content += `<time-modification><actual-notes>${group.tuplet.n}</actual-notes><normal-notes>${group.tuplet.m}</normal-notes><normal-type>${TYPES[Math.log2(group.tuplet.unit)]}</normal-type></time-modification>`
              const own = [
                ...(stops ? ['<tied type="stop"/>'] : []),
                ...(starts ? ['<tied type="start"/>'] : []),
                ...(pi ? [] : notations),
              ]
              if (own.length) content += tag('notations', own.join(''))
              content += '</note>'
            }
          })
        }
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
  const text = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"><work><work-title>${x(doc.meta.title)}</work-title></work>${doc.meta.composer ? `<identification><creator type="composer">${x(doc.meta.composer)}</creator></identification>` : ''}<part-list>${parts.map((p) => p.definition).join('')}</part-list>\n${parts.map((p) => p.body).join('\n')}\n</score-partwise>\n`
  return { text, report }
}
