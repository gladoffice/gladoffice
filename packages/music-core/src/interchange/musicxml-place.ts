// SPDX-License-Identifier: Apache-2.0
/** MusicXML direction placement: each mark goes on the voice event it belongs to. */
import {
  isAccentDynamic,
  timeVoice,
  voiceEvents,
  voicesIn,
  type Bar,
  type Dynamic,
  type NoteEvent,
  type Pedal,
  type Track,
  type VoiceNo,
} from '../model'
import { keepMarks } from './musicxml-keep'
import { close, type ReadOrnament } from './musicxml-notes'
import { keptWords, mergeMark, type DirectionMark } from './musicxml-directions'
import type { InterchangeNote } from './report'
import { checkScore } from '../check'
import type { MusicDoc } from '../model'

export function directionPlacer(bars: Bar[], contexts: readonly { ticks: number }[]) {
  /**
   * A pedal mark keeps its exact time: on an event of any voice that starts then, else
   * inside the voice-1 event sounding then (`pedalAt`, docs/spec/music.md, Schema 4).
   */
  const placePedal = (pedal: Pedal, direction: DirectionMark, track: Track, mi: number) => {
    let at = direction.at
    for (let bi = mi; bi < bars.length; bi++) {
      const length = contexts[bi]!.ticks
      if (at >= length - 1e-6 && bi < bars.length - 1) {
        at -= length
        continue
      }
      const notes = bars[bi]!.notes[track.id]!
      const timed = voicesIn(notes).flatMap((v) => timeVoice(voiceEvents(notes, v)))
      const exact = timed.find((e) => !e.event.grace && close(e.start, at))
      if (exact) {
        exact.event.pedal = mergeMark('pedal', exact.event.pedal, pedal)!
        return
      }
      const inside = timeVoice(voiceEvents(notes, 1)).find(
        (e) => !e.event.grace && e.start < at && at < e.start + e.ticks,
      )
      if (!inside) {
        // a lift at the very end changes nothing: the pedal lifts at the end anyway
        if (pedal === 'up' && bi === bars.length - 1 && at >= length - 1e-6) return
        break
      }
      const offset = Math.round((at - inside.start) * 1e6) / 1e6
      const list = (inside.event.pedalAt ??= [])
      const same = list.find((m) => close(m.at, offset))
      if (same) same.pedal = mergeMark('pedal', same.pedal, pedal)!
      else {
        list.push({ at: offset, pedal })
        list.sort((a, b) => a.at - b.at)
      }
      return
    }
    keepMarks(bars, direction, ['pedal'], mi, track.id, undefined, [
      'pedal mark after final voice event',
    ])
  }
  /** per event, per mark, how to keep the direction that set it if a later one replaces it */
  const setBy = new Map<NoteEvent, Map<string, () => void>>()
  /**
   * A direction goes on the event of its voice (voice 1 unless it names one) at its time,
   * else on any voice's event at that time, else on its voice's next event (reported).
   */
  const placeDirection = (
    direction: DirectionMark,
    track: Track,
    voiceMap: Map<string, number> | undefined,
    mi: number,
  ) => {
    if (direction.marks.pedal && Object.keys(direction.marks).length === 1)
      return placePedal(direction.marks.pedal, direction, track, mi)
    const voice = direction.voice ? (voiceMap?.get(direction.voice) ?? 1) : 1
    let at = direction.at
    for (let bi = mi; bi < bars.length; bi++) {
      const notes = bars[bi]!.notes[track.id]!
      const events = timeVoice(voiceEvents(notes, voice as VoiceNo))
      let skipGrace = bi === mi ? direction.skipGrace : 0
      let next = events.find((e) => {
        if (e.start < at - 1e-6) return false
        if (skipGrace && e.event.grace && close(e.start, at)) {
          skipGrace--
          return false
        }
        return true
      })
      if (!next || !close(next.start, at)) {
        const others = voicesIn(notes)
          .filter((v) => v !== voice)
          .flatMap((v) => timeVoice(voiceEvents(notes, v)))
          .filter((e) => !e.event.grace && e.start >= at - 1e-6)
          .sort((a, b) => a.start - b.start)
        // an exact onset in another voice; else, when this voice ends first, that voice's next
        const exact = others.find((e) => close(e.start, at))
        if (exact) next = exact
        else next ??= others[0]
      }
      if (next) {
        if (!close(next.start, at)) {
          // marks that can change sound are reported apart from mere placement
          const what = direction.marks.pedal
            ? 'pedal mark'
            : direction.marks.tech
              ? 'technique mark'
              : direction.marks.ornAcc !== undefined
                ? 'ornament accidental'
                : 'direction'
          direction.report('approximated', `${what} moved to nearest following voice event`)
        }
        const event = next.event
        const setters = setBy.get(event) ?? new Map<string, () => void>()
        setBy.set(event, setters)
        for (const [key, v] of Object.entries(direction.marks)) {
          // not on a grace note: an export writes kept marks after the grace notes of their
          // time, where they would go to the main note
          const keepThis = () =>
            event.grace || keepMarks(bars, direction, [key], mi, track.id, voiceMap)
          if (key === 'ornAcc') {
            const orn = next.event.orn as ReadOrnament | undefined
            if (!orn) {
              keepMarks(bars, direction, [key], mi, track.id, voiceMap, [
                'accidental words without an ornament',
              ])
              continue
            }
            const field = orn.type === 'mordent' ? 'lower' : 'upper'
            const natural = field === 'lower' ? orn.lowerNatural : orn.upperNatural
            orn[field] = natural! + (v as number)
            orn[field === 'lower' ? 'accLower' : 'accUpper'] = v as 0
            continue
          }
          const before = next.event[key as 'dyn'] as unknown
          // a level and an accent at one event (ff with fz): the level holds on after it
          if (
            key === 'dyn' &&
            before !== undefined &&
            before !== v &&
            isAccentDynamic(before as Dynamic) !== isAccentDynamic(v as Dynamic)
          ) {
            direction.report('approximated', 'level and accent dynamic at one event; level kept')
            // the accent is kept as written (Kept MusicXML elements)
            if (isAccentDynamic(before as Dynamic)) {
              setters.get(key)?.()
              setters.set(key, keepThis)
              next.event.dyn = v as Dynamic
            } else keepThis()
            continue
          }
          const merged = mergeMark(key, before, v)
          if (merged === undefined) {
            direction.report('approximated', `colliding ${key}; last mark used`)
            setters.get(key)?.()
            if (key === 'hairpin') delete event.hairpinText
          }
          setters.set(key, keepThis)
          Object.assign(next.event, { [key]: merged ?? v })
          if (key === 'words') next.event.words = keptWords(next.event.words!, direction.report)
        }
        return
      }
      at -= contexts[bi]!.ticks
    }
    keepMarks(bars, direction, Object.keys(direction.marks), mi, track.id, voiceMap, [
      'direction after final voice event',
    ])
  }
  return placeDirection
}

/**
 * A hairpin still open after its track's last mark ends at the track's last event (a rest too)
 * after it, as playback already read it; one on that event itself is left out (interchange.md,
 * Marks left open at the end; rule R5). Marks are taken in the order check takes them.
 */
export function closeOpenHairpins(bars: Bar[], report: InterchangeNote[]) {
  const tracks = new Set(bars.flatMap((bar) => Object.keys(bar.notes)))
  for (const track of tracks) {
    let open: NoteEvent | undefined
    let last: NoteEvent | undefined
    // whether the open hairpin's start is also where the hairpin before it ends
    let ends = false
    for (const bar of bars) {
      const events = bar.notes[track] ?? []
      const timed = [...voicesIn(events)]
        .flatMap((voice) => timeVoice(voiceEvents(events, voice)))
        .sort((a, b) => a.start - b.start)
      for (const { event } of timed) {
        const starts = event.hairpin === 'cresc' || event.hairpin === 'dim'
        if (starts) ends = !!open && !event.dyn
        if (event.dyn || event.hairpin) open = last = undefined
        if (starts) open = event
        else if (open && !event.grace) last = event
      }
    }
    if (!open) continue
    if (!last) {
      if (ends) open.hairpin = 'end'
      else delete open.hairpin
      delete open.hairpinText
      report.push({ kind: 'dropped', what: "hairpin on the part's last event left out" })
      continue
    }
    last.hairpin = 'end'
    report.push({
      kind: 'approximated',
      what: "hairpin with no end closed at the part's last event",
    })
  }
}

/**
 * Leaves out every slur start check finds without an end, after it paired cross-staff slurs:
 * no program draws or plays it (interchange.md, Marks left open at the end).
 */
export function dropOpenSlurs(doc: MusicDoc, report: InterchangeNote[]) {
  // a start check finds open can hide an earlier open start of its number (it replaced it)
  for (;;) {
    const open = checkScore(doc).filter((issue) => issue.code === 'slur-open')
    if (!open.length) return
    for (const issue of open) {
      const bar = doc.sections.find((s) => s.id === issue.section)!.bars[issue.bar! - 1]!
      const event = voiceEvents(bar.notes[issue.track!]!, issue.voice ?? 1)[issue.note! - 1]!
      const start = event.slur!.start!.filter((k) => k !== issue.value)
      const end = event.slur!.end
      if (start.length || end)
        event.slur = { ...(end ? { end } : {}), ...(start.length ? { start } : {}) }
      else delete event.slur
      report.push({
        kind: 'dropped',
        measure: issue.bar!,
        what: 'slur start with no stop left out',
      })
    }
  }
}
