// SPDX-License-Identifier: Apache-2.0
import {
  TICKS_PER_WHOLE,
  durationTicks,
  nudgePitch,
  parseKey,
  sectionContexts,
  voiceEvents,
  type CurveName,
  type CurvePoint,
  type Duration,
  type MusicDoc,
  type VoiceNo,
} from '@gladoffice/music-core'
import { playedNotes, type PlayedNote } from '@gladoffice/music-core/played-notes'
import type { Address } from '../controller.svelte'
import { displayBars } from '../loop'

export type RollNote = PlayedNote & { section: string; key: string; spelled?: string[] }
export const head = (n: RollNote): Address => ({
  section: n.section,
  ...n.events[0]!,
  ...(n.voice === 1 ? {} : { voice: n.voice }),
})
export const gridStep = (dur: Duration) => Math.min(TICKS_PER_WHOLE / 16, durationTicks(dur))
export const endWidth = (width: number) => Math.min(6, width / 3)
export const snap = (ticks: number, step: number) => Math.round(ticks / step) * step
export const resizeBy = (ticks: number, delta: number, step: number) =>
  Math.max(step - ticks, snap(delta, step))

export function rollModel(doc: MusicDoc, track: string) {
  const written = displayBars(doc)
  const offsets = new Map<string, number>()
  const notes: RollNote[] = []
  let total = 0,
    index = 0
  const bars = doc.sections.flatMap((section) => {
    offsets.set(section.id, index)
    const offset = total
    const list = sectionContexts(doc, section).map(({ ticks, timeSig, key }) => {
      const start = total
      total += ticks
      return {
        ...written[index]!,
        index: index++,
        start,
        ticks,
        key,
        beat: TICKS_PER_WHOLE / timeSig[1],
        name: section.name,
        notes: [] as RollNote[],
      }
    })
    for (const n of playedNotes(doc, section, track)) {
      const { bar, note } = n.events[0]!
      const spelled = voiceEvents(section.bars[bar - 1]!.notes[track]!, n.voice)[note - 1]!.spelled
      const item = {
        ...n,
        section: section.id,
        key: list[bar - 1]!.key,
        spelled,
        start: offset + n.start,
      }
      notes.push(item)
      // A chain starting off screen still appears in each bar it crosses.
      for (let b = bar - 1; b < n.events.at(-1)!.bar; b++) list[b]!.notes.push(item)
    }
    return list
  })
  notes.sort((a, b) => a.start - b.start)
  const barAt = (section: string, bar: number) => bars[offsets.get(section)! + bar - 1]!
  function indexAt(tick: number) {
    let lo = 0,
      hi = bars.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (bars[mid]!.start <= tick) lo = mid + 1
      else hi = mid
    }
    return Math.max(0, lo - 1)
  }
  return { bars, notes, barAt, indexAt, total, track }
}
export type RollModel = ReturnType<typeof rollModel>
type Model = RollModel

/** A track's points of one curve on the roll's time, every written bar once. */
export const rollCurve = (doc: MusicDoc, model: Model, track: string, name: CurveName) =>
  model.bars.flatMap((b) =>
    (section(doc, b.section).bars[b.bar - 1]!.curves?.[track]?.[name] ?? []).map((p) => ({
      at: b.start + p.at,
      value: p.value,
    })),
  )

/** The grid place next to `tick`, counted from its bar's start, at most the next bar's. */
export function snapInBar(model: Model, tick: number, step: number) {
  const bar = model.bars[model.indexAt(tick)]!
  return bar.start + Math.min(bar.ticks, snap(tick - bar.start, step))
}

/** The ops that turn one curve of the roll into another: the bars whose points differ. */
export function curveOps(
  track: string,
  param: CurveName,
  before: CurvePoint[],
  after: CurvePoint[],
  model: Model,
) {
  const inBar = (points: CurvePoint[], b: Model['bars'][number]) =>
    points
      .filter((p) => p.at >= b.start && p.at < b.start + b.ticks)
      .map((p) => ({ at: p.at - b.start, value: p.value }))
  return model.bars.flatMap((b) => {
    const points = inBar(after, b)
    if (JSON.stringify(points) === JSON.stringify(inBar(before, b))) return []
    return [{ op: 'setTrackCurve', track, param, section: b.section, bar: b.bar, points }]
  })
}
const section = (doc: MusicDoc, id: string) => doc.sections.find((s) => s.id === id)!

export function entryAt(model: Model, tick: number, pitch: number, dur: Duration, voice: VoiceNo) {
  if (tick < 0 || tick >= model.total || pitch < 0 || pitch > 127) return
  const bar = model.bars[model.indexAt(tick)]!
  const step = gridStep(dur)
  const at = Math.floor((tick - bar.start) / step) * step
  const start = bar.start + at
  const next = model.bars.slice(bar.index + 1).find((b) => b.section !== bar.section)
  const ticks = Math.min(durationTicks(dur), (next?.start ?? model.total) - start)
  return {
    op: 'addNotesAt',
    track: model.track,
    section: bar.section,
    voice,
    notes: [{ bar: bar.bar, at, ticks, pitch }],
  }
}

export function selection(model: Model, addresses: Address[], pitch?: number) {
  const set = new Set<RollNote>()
  for (const a of addresses) {
    for (const n of model.barAt(a.section, a.bar).notes)
      if (
        n.voice === (a.voice ?? 1) &&
        (pitch === undefined || pitch === n.pitch) &&
        n.events.some((e) => e.bar === a.bar && e.note === a.note)
      )
        set.add(n)
  }
  return set
}

/** The notes of one voice that a band touches: the edited `voice`'s, when it touches any. */
export function inBand(
  notes: RollNote[],
  left: number,
  right: number,
  low: number,
  high: number,
  voice: VoiceNo,
) {
  const hits = notes.filter(
    (n) => n.start <= right && n.start + n.ticks >= left && n.pitch >= low && n.pitch <= high,
  )
  const v = hits.some((n) => n.voice === voice) ? voice : hits[0]?.voice
  return hits.filter((n) => n.voice === v)
}

export type Change = {
  remove?: true
  lengthen?: number
  moveTicks?: number
  semitones?: number
  steps?: number
}
export function shift(n: RollNote, change: Change) {
  return change.steps
    ? nudgePitch(n.pitch, change, parseKey(n.key) ?? parseKey('C major')!, n.spelled) - n.pitch
    : (change.semitones ?? 0)
}

export function reshape(track: string, notes: RollNote[], { steps, ...change }: Change) {
  type Ref = { bar: number; note: number; voice: VoiceNo; pitch: number }
  const groups = new Map<string, { section: string; semitones?: number; notes: Ref[] }>()
  for (const n of notes) {
    const semitones = steps ? shift(n, { steps }) : change.semitones
    const key = JSON.stringify([n.section, semitones])
    if (!groups.has(key)) groups.set(key, { section: n.section, semitones, notes: [] })
    groups.get(key)!.notes.push({ ...n.events[0]!, voice: n.voice, pitch: n.pitch })
  }
  // Move wider intervals first so a chord pitch can step into the vacated pitch.
  return [...groups.values()]
    .sort((a, b) => Math.abs(b.semitones ?? 0) - Math.abs(a.semitones ?? 0))
    .map((group) => ({ op: 'reshapeNotes', track, ...change, ...group }))
}
