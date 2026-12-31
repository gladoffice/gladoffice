// SPDX-License-Identifier: Apache-2.0
// Applying the bar, section, form, global and track ops (../ops.ts).
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import { MAX_BARS, MAX_FORM, MAX_KEPT_IN_BAR, MAX_SECTIONS, MAX_TRACKS } from '../file'
import {
  BPM_RANGE,
  DEFAULT_COMPRESSION,
  barSteps,
  clone,
  defaultParams,
  sectionContexts,
  DRUM_PRESETS,
  type AutoPattern,
  type InstrumentPreset,
  type MusicDoc,
  type Section,
  type Track,
} from '../model'
import { knownPreset } from '../preset-compat'
import { instrumentSpecs, keepSounds } from '../played-track'
import { cleanMetadata, readMetadata } from '@gladoffice/gladformat/metadata'
import { isMusicTitle } from '../file-meta'
import { FreezeError, dropOverrides, freezeTrack, newTrack } from '../tracks'
import { setBarClef } from '../clefs'
import { CURVES, setBarCurve } from '../curves'
import { TAB_TUNINGS, stringName } from '../tab'
import { keyName, parseKey } from '../theory'
import { accompanimentStyleOps, fittingStyles } from '../styles'
import { generatedSection } from './generate-section'
import { copyClefs } from './keep-clefs'
import type { MusicOp } from './schemas'
import { rejected } from './catalog'
import {
  changeKey,
  findSection,
  findBar,
  findTrack,
  uniqueId,
  emptyBar,
  resizeDrums,
} from './helpers'

/** Bar, section, form, global and track ops. */
export function applyStructureOp(
  doc: MusicDoc,
  op: Extract<
    MusicOp,
    {
      op:
        | 'addBar'
        | 'deleteBar'
        | 'duplicateBar'
        | 'addSection'
        | 'renameSection'
        | 'duplicateSection'
        | 'deleteSection'
        | 'setForm'
        | 'setGlobal'
        | 'setTrackInstrument'
        | 'setTrackMix'
        | 'setSectionMix'
        | 'setTrackPattern'
        | 'setAccompanimentStyle'
        | 'setMaster'
        | 'setMeta'
        | 'addTrack'
        | 'deleteTrack'
        | 'duplicateTrack'
        | 'moveTrack'
        | 'setTrackName'
        | 'setTrackClef'
        | 'setTrackTranspose'
        | 'setTrackTab'
        | 'freezeTrack'
    }
  >,
): string {
  switch (op.op) {
    case 'addBar': {
      const section = findSection(doc, op.section)
      if (section.bars.length >= MAX_BARS)
        throw rejected(`a section keeps at most ${MAX_BARS} bars; delete a bar first`, op.op)
      const at = op.at ?? section.bars.length + 1
      if (at > section.bars.length + 1)
        throw new OpError(`at ${at} out of range (1-${section.bars.length + 1})`, 'out_of_range', {
          valid_range: [1, section.bars.length + 1],
        })
      section.bars.splice(at - 1, 0, emptyBar())
      return `${section.name}: bar ${at} added`
    }
    case 'deleteBar': {
      const section = findSection(doc, op.section)
      findBar(section, op.bar)
      if (section.bars.length === 1) throw rejected('a section keeps at least one bar', op.op)
      section.bars.splice(op.bar - 1, 1)
      return `${section.name}: bar ${op.bar} deleted`
    }
    case 'duplicateBar': {
      const section = findSection(doc, op.section)
      const last = op.toBar ?? op.bar
      findBar(section, op.bar)
      findBar(section, last)
      if (last < op.bar) throw rejected(`toBar ${last} comes before bar ${op.bar}`, op.op)
      const block = section.bars.slice(op.bar - 1, last)
      if (section.bars.length + block.length > MAX_BARS)
        throw rejected(`a section keeps at most ${MAX_BARS} bars; delete a bar first`, op.op)
      // a copy keeps its bars' time signature and key: a copy after a change of either
      // would otherwise read its notes, chords and tempos in the new one (format-ops.md)
      const source = sectionContexts(doc, section).slice(op.bar - 1, last)
      const copies = block.map((bar) => clone(bar))
      copyClefs(doc, block, copies)
      let { key, timeSig } = source.at(-1)!
      copies.forEach((bar, i) => {
        const wanted = source[i]!
        if (!bar.timeSig && (timeSig[0] !== wanted.timeSig[0] || timeSig[1] !== wanted.timeSig[1]))
          bar.timeSig = [wanted.timeSig[0], wanted.timeSig[1]]
        if (!bar.key && key !== wanted.key) bar.key = wanted.key
        ;({ key, timeSig } = wanted)
      })
      section.bars.splice(last, 0, ...copies)
      return last === op.bar
        ? `${section.name}: bar ${op.bar} duplicated`
        : `${section.name}: bars ${op.bar}-${last} duplicated`
    }
    case 'addSection': {
      if (doc.sections.length >= MAX_SECTIONS)
        throw rejected(
          `a score keeps at most ${MAX_SECTIONS} sections; delete a section first`,
          op.op,
        )
      if (op.inForm !== false && doc.form.length >= MAX_FORM)
        throw rejected(
          `a score keeps at most ${MAX_FORM} form entries; shorten the form or use inForm: false`,
          op.op,
        )
      const taken = doc.sections.map((s) => s.id)
      if (op.id && taken.includes(op.id)) throw rejected(`section id "${op.id}" is taken`, op.op)
      const id = op.id ?? uniqueId(op.name, taken)
      if (op.generate) {
        if (op.after !== undefined || op.bars !== undefined || op.inForm !== undefined)
          throw rejected(
            `generate sets the place and the bars; leave out after, bars and inForm`,
            op.op,
          )
        if (!doc.tracks.some((t) => t.kind === 'auto'))
          throw rejected('the song has no auto tracks (addTrack kind "auto" adds one)', op.op)
        const made = generatedSection(doc, op.generate)
        if (!made)
          throw rejected(
            'no chord symbols to make it from; setChord or harmonize writes them',
            op.op,
          )
        const add = op.generate === 'intro' ? 'unshift' : 'push'
        doc.sections[add]({ id, name: op.name, ...made })
        doc.form[add](id)
        return `${op.generate} "${op.name}" (${id}) added: ${made.bars.length} bars`
      }
      const index = op.after
        ? doc.sections.indexOf(findSection(doc, op.after)) + 1
        : doc.sections.length
      doc.sections.splice(index, 0, {
        id,
        name: op.name,
        bars: Array.from({ length: op.bars ?? 4 }, emptyBar),
      })
      if (op.inForm !== false) doc.form.push(id)
      return `section "${op.name}" (${id}) added`
    }
    case 'renameSection': {
      const section = findSection(doc, op.section)
      section.name = op.name
      return `section ${section.id} renamed "${op.name}"`
    }
    case 'duplicateSection': {
      const section = findSection(doc, op.section)
      if (doc.sections.length >= MAX_SECTIONS)
        throw rejected(
          `a score keeps at most ${MAX_SECTIONS} sections; delete a section first`,
          op.op,
        )
      if (op.inForm !== false && doc.form.length >= MAX_FORM)
        throw rejected(
          `a score keeps at most ${MAX_FORM} form entries; shorten the form or use inForm: false`,
          op.op,
        )
      const id = uniqueId(
        section.id,
        doc.sections.map((s) => s.id),
      )
      const copy = { ...clone(section), id, name: op.name ?? section.name }
      copyClefs(doc, section.bars, copy.bars)
      doc.sections.splice(doc.sections.indexOf(section) + 1, 0, copy)
      if (op.inForm !== false) doc.form.push(id)
      return `section "${section.name}" duplicated as ${id}`
    }
    case 'deleteSection': {
      const section = findSection(doc, op.section)
      if (doc.sections.length === 1) throw rejected('a score keeps at least one section', op.op)
      const form = doc.form.filter((id) => id !== section.id)
      if (!form.length) throw rejected('the form would be empty; setForm first', op.op)
      doc.sections.splice(doc.sections.indexOf(section), 1)
      doc.form = form
      return `section "${section.name}" deleted`
    }
    case 'setForm': {
      for (const id of op.form) findSection(doc, id)
      doc.form = [...op.form]
      return `form: ${op.form.join(' ')}`
    }
    case 'setGlobal': {
      const parts: string[] = []
      if (op.bpm !== undefined) {
        const scaled = op.keepTempos ? 0 : scaleTempos(doc, op.bpm)
        doc.global.bpm = op.bpm
        parts.push(`${op.bpm} BPM${scaled ? ` (${scaled} written tempos scaled)` : ''}`)
      }
      if (op.key !== undefined) {
        const key = parseKey(op.key)
        if (!key)
          throw rejected(`unknown key "${op.key}" (write it as "D major" or "B minor")`, op.op)
        changeKey(doc, () => (doc.global.key = keyName(key)))
        parts.push(doc.global.key)
      }
      if (op.timeSig !== undefined) {
        doc.global.timeSig = [op.timeSig[0], op.timeSig[1]]
        resizeDrums(doc)
        parts.push(`${op.timeSig[0]}/${op.timeSig[1]}`)
      }
      if (op.fills !== undefined) {
        if (op.fills) doc.global.fills = true
        else delete doc.global.fills
        parts.push(`drum fills ${op.fills ? 'on' : 'off'}`)
      }
      return parts.join(', ') || 'no change'
    }
    case 'setTrackInstrument': {
      const track = findTrack(doc, op.track)
      if (op.preset !== undefined) {
        track.instrument = {
          preset: op.preset as InstrumentPreset,
          params: defaultParams(op.preset as InstrumentPreset),
        }
      }
      // a kept voice takes its own parameters; an old file's unknown preset keeps its own
      // (format-ops.md, File format)
      const specs = instrumentSpecs(track)
      if (op.params && !Object.keys(specs).length && !knownPreset(track.instrument.preset))
        throw rejected(
          `${track.name} plays "${track.instrument.preset}", which this version does not have: choose a preset first`,
          op.op,
        )
      for (const [name, value] of Object.entries(op.params ?? {})) {
        const spec = specs[name]
        if (!spec) {
          const guess = didYouMean(name, Object.keys(specs))
          throw new OpError(
            `"${name}" is not a parameter of ${track.instrument.preset}`,
            'op_rejected',
            { available: Object.keys(specs), ...(guess ? { did_you_mean: guess } : {}) },
          )
        }
        if (value < spec.min || value > spec.max)
          throw new OpError(`${name} ${value} is outside ${spec.min}-${spec.max}`, 'out_of_range', {
            valid_range: [spec.min, spec.max],
          })
        track.instrument.params[name] = value
      }
      return `${track.name}: ${track.instrument.preset}${op.params ? ` (${Object.keys(op.params).join(', ')})` : ''}`
    }
    case 'setTrackMix': {
      const track = findTrack(doc, op.track)
      const { op: _op, track: _track, ...mix } = op
      Object.assign(track.mix, mix)
      return `${track.name}: mix ${Object.keys(mix).join(', ')}`
    }
    case 'setSectionMix': {
      const section = findSection(doc, op.section)
      if (op.gainDb === undefined && op.mute === undefined && op.cutTails === undefined)
        throw rejected('give gainDb, mute, cutTails or more', op.op)
      if (op.track === undefined) {
        if (op.gainDb !== undefined || op.mute !== undefined)
          throw rejected(
            'gainDb and mute need a track; only cutTails applies to a whole section',
            op.op,
          )
        return sectionCut(section, op.cutTails!)
      }
      const track = findTrack(doc, op.track)
      const entry = { ...section.mix?.[track.id] }
      if (op.cutTails !== undefined) {
        if (op.cutTails) entry.cutTails = true
        else delete entry.cutTails
      }
      if (op.gainDb !== undefined) {
        if (op.gainDb) entry.gainDb = op.gainDb
        else delete entry.gainDb
      }
      if (op.mute !== undefined) {
        if (op.mute) entry.mute = true
        else delete entry.mute
      }
      const mix = { ...section.mix }
      if (Object.keys(entry).length) mix[track.id] = entry
      else delete mix[track.id]
      if (Object.keys(mix).length) section.mix = mix
      else delete section.mix
      return `${track.name} in ${section.name}: ${entry.mute ? 'muted' : 'plays'}${entry.gainDb ? ` ${entry.gainDb > 0 ? '+' : ''}${entry.gainDb} dB` : ''}${entry.cutTails ? ', tails cut at its start' : ''}`
    }
    case 'setAccompanimentStyle': {
      const section = op.section === undefined ? undefined : findSection(doc, op.section)
      const band = doc.tracks.filter((t) => t.kind === 'auto')
      if (!band.length)
        throw rejected('the song has no auto tracks (addTrack kind "auto" adds one)', op.op)
      if (op.style === 'none' && section) {
        // a bar's own pattern would still play over the section's silence
        for (const track of band) {
          for (const bar of section.bars) if (bar.patterns) delete bar.patterns[track.id]
          section.patterns = { ...section.patterns, [track.id]: null }
        }
        for (const bar of section.bars)
          if (bar.patterns && !Object.keys(bar.patterns).length) delete bar.patterns
        return `No accompaniment in ${section.name}: ${band.length} auto track(s) silent`
      }
      if (op.style === 'none') {
        if (band.length === doc.tracks.length)
          throw rejected('a score keeps at least one track; add a notes track first', op.op)
        for (const track of band) applyStructureOp(doc, { op: 'deleteTrack', track: track.id })
        return `No accompaniment: ${band.length} auto track(s) removed`
      }
      const fitting = fittingStyles(doc).map((s) => s.id)
      if (!fitting.includes(op.style))
        throw rejected(
          `${op.style} does not fit ${doc.global.timeSig.join('/')}; styles that fit: ${fitting.join(', ') || 'none'}`,
          op.op,
        )
      const ops = accompanimentStyleOps(doc, op.style, section?.id)
      if (!ops.length)
        throw rejected(`${op.style} changes none of the auto tracks (a pad keeps its own)`, op.op)
      for (const pattern of ops)
        applyStructureOp(doc, pattern as Extract<MusicOp, { op: 'setTrackPattern' }>)
      return `Accompaniment style ${op.style}${section ? ` in ${section.name}` : ''}: ${ops.length} pattern(s)`
    }
    case 'setTrackPattern': {
      const track = findTrack(doc, op.track, 'auto')
      if (op.pattern && op.pattern !== 'inherit') {
        if (op.pattern.role !== track.role)
          throw rejected(
            `"${track.id}" plays ${track.role} patterns, not ${op.pattern.role}`,
            op.op,
          )
        if (op.pattern.role === 'drums' && op.pattern.steps.length !== barSteps(doc.global.timeSig))
          throw rejected(
            `a drum row has one step per 16th: ${barSteps(doc.global.timeSig)} steps`,
            op.op,
          )
      }
      if (op.section === undefined) {
        if (op.bar !== undefined) throw rejected('a bar override needs its section', op.op)
        if (!op.pattern || op.pattern === 'inherit')
          throw rejected('a track default is a pattern; silence a section or bar instead', op.op)
        track.pattern = op.pattern as AutoPattern
        return `${track.name}: pattern`
      }
      const section = findSection(doc, op.section)
      const owner: { patterns?: Record<string, AutoPattern | null> } =
        op.bar === undefined ? section : findBar(section, op.bar)
      if (op.pattern === 'inherit') {
        if (owner.patterns) delete owner.patterns[track.id]
        if (owner.patterns && !Object.keys(owner.patterns).length) delete owner.patterns
      } else {
        owner.patterns = { ...owner.patterns, [track.id]: op.pattern as AutoPattern | null }
      }
      const where = `${section.name}${op.bar !== undefined ? ` bar ${op.bar}` : ''}`
      return `${track.name} in ${where}: ${op.pattern === null ? 'silent' : op.pattern === 'inherit' ? 'inherits' : 'pattern'}`
    }
    case 'setMaster': {
      const { op: _op, reverb, keepSounds: keep, ...rest } = op
      // the song's instrument sounds kept in it, or not (music.md, Instrument sounds as data)
      if (keep !== undefined) keepSounds(doc, keep)
      Object.assign(doc.master, rest)
      // the default is not stored, so the file stays as it was (schema 4 only when needed)
      if (doc.master.compression === DEFAULT_COMPRESSION) delete doc.master.compression
      if (reverb) Object.assign(doc.master.reverb, reverb)
      return `master: ${[...Object.keys(rest), ...(keep === undefined ? [] : [keep ? 'sounds kept' : 'sounds not kept']), ...(reverb ? Object.keys(reverb).map((k) => `reverb ${k}`) : [])].join(', ')}`
    }
    case 'setMeta': {
      const { op: _op, title, ...fields } = op
      // the common metadata, checked as setDocumentInfo checks it, and the title as the
      // reader checks it (format-ops.md, Song metadata)
      const bad: string[] = []
      if (title !== undefined && !isMusicTitle(title)) bad.push('title')
      readMetadata(fields, (path) => bad.push(path))
      if (bad.length)
        throw rejected(
          `setMeta: ${bad.join(', ')} ${bad.length > 1 ? 'are' : 'is'} not valid (strings, lists of strings; authors [{name, role?}]; license an SPDX expression; language a list of BCP 47 tags)`,
          op.op,
        )
      if (title !== undefined) doc.meta.title = title
      const { title: kept, transcription } = doc.meta
      doc.meta = {
        title: kept,
        ...cleanMetadata({ ...doc.meta, ...fields }),
        ...(transcription ? { transcription } : {}),
      }
      return 'song metadata'
    }
    case 'addTrack': {
      if (doc.tracks.length >= MAX_TRACKS)
        throw rejected(`a score keeps at most ${MAX_TRACKS} tracks; delete a track first`, op.op)
      const taken = doc.tracks.map((t) => t.id)
      if (op.id && taken.includes(op.id)) throw rejected(`track id "${op.id}" is taken`, op.op)
      let track: Track
      try {
        track = newTrack(doc, {
          kind: op.kind ?? 'notes',
          ...(op.role ? { role: op.role } : {}),
          ...(op.drum ? { drum: op.drum } : {}),
          ...(op.preset ? { preset: op.preset as InstrumentPreset } : {}),
          ...(op.name ? { name: op.name } : {}),
          id: '',
        })
      } catch (error) {
        throw rejected((error as Error).message, op.op)
      }
      track.id = op.id ?? uniqueId(track.name, taken, 'track')
      const at = op.at ?? doc.tracks.length + 1
      if (at > doc.tracks.length + 1)
        throw new OpError(`at ${at} out of range (1-${doc.tracks.length + 1})`, 'out_of_range', {
          valid_range: [1, doc.tracks.length + 1],
        })
      doc.tracks.splice(at - 1, 0, track)
      return `track "${track.name}" (${track.id}) added`
    }
    case 'deleteTrack': {
      const track = findTrack(doc, op.track)
      if (doc.tracks.length === 1) throw rejected('a score keeps at least one track', op.op)
      doc.tracks.splice(doc.tracks.indexOf(track), 1)
      for (const section of doc.sections) {
        for (const bar of section.bars) {
          delete bar.notes[track.id]
          bar.extra = bar.extra?.filter((x) => x.track !== track.id)
          if (!bar.extra?.length) delete bar.extra
          for (const name of CURVES) setBarCurve(bar, track.id, name, [])
          setBarClef(bar, track.id)
        }
        if (section.mix && track.id in section.mix) {
          delete section.mix[track.id]
          if (!Object.keys(section.mix).length) delete section.mix
        }
      }
      dropOverrides(doc, track.id)
      return `track "${track.name}" deleted`
    }
    case 'duplicateTrack': {
      const track = findTrack(doc, op.track)
      if (doc.tracks.length >= MAX_TRACKS)
        throw rejected(`a score keeps at most ${MAX_TRACKS} tracks; delete a track first`, op.op)
      const id = uniqueId(
        track.id,
        doc.tracks.map((t) => t.id),
        'track',
      )
      doc.tracks.splice(doc.tracks.indexOf(track) + 1, 0, {
        ...clone(track),
        id,
        name: op.name ?? track.name,
      })
      const copy = (owner: { patterns?: Record<string, AutoPattern | null> }) => {
        if (owner.patterns && track.id in owner.patterns)
          owner.patterns[id] = clone(owner.patterns[track.id]!)
      }
      for (const section of doc.sections) {
        copy(section)
        if (section.mix?.[track.id]) section.mix[id] = clone(section.mix[track.id]!)
        for (const bar of section.bars) {
          copy(bar)
          if (bar.notes[track.id]) bar.notes[id] = clone(bar.notes[track.id]!)
          if (bar.curves?.[track.id]) bar.curves[id] = clone(bar.curves[track.id]!)
          if (bar.clefs?.[track.id]) setBarClef(bar, id, bar.clefs[track.id])
          // as many as the bar can hold, so the score still saves
          for (const x of bar.extra?.filter((k) => k.track === track.id) ?? [])
            if (bar.extra!.length < MAX_KEPT_IN_BAR) bar.extra!.push({ ...x, track: id })
        }
      }
      return `track "${track.name}" duplicated as ${id}`
    }
    case 'moveTrack': {
      const track = findTrack(doc, op.track)
      if (op.to > doc.tracks.length)
        throw new OpError(`to ${op.to} out of range (1-${doc.tracks.length})`, 'out_of_range', {
          valid_range: [1, doc.tracks.length],
        })
      doc.tracks.splice(doc.tracks.indexOf(track), 1)
      doc.tracks.splice(op.to - 1, 0, track)
      return `track "${track.name}" moved to ${op.to}`
    }
    case 'setTrackName': {
      const track = findTrack(doc, op.track)
      const before = track.name
      track.name = op.name
      return `track "${before}" (${track.id}) renamed "${op.name}"`
    }
    case 'setTrackClef': {
      const track = findTrack(doc, op.track)
      if (track.kind !== 'notes') throw rejected('only a notes track has a clef', op.op)
      if (DRUM_PRESETS.includes(track.instrument.preset))
        throw rejected("a drum voice's track keeps the percussion staff", op.op)
      if (op.section !== undefined) {
        const section = findSection(doc, op.section)
        const no = op.bar ?? 1
        const bar = findBar(section, no)
        setBarClef(bar, track.id, op.clef ?? undefined)
        // a MusicXML clef kept inside the bar before announced the clef that was here
        const bars = doc.sections.flatMap((s) => s.bars)
        const before = bars[bars.indexOf(bar) - 1]
        if (before?.extra) {
          before.extra = before.extra.filter(
            (x) => x.track !== track.id || !x.xml.includes('<clef'),
          )
          if (!before.extra.length) delete before.extra
        }
        return `track "${track.name}" (${track.id}): ${op.clef ? `${op.clef} clef from` : 'no clef change in'} ${section.name} bar ${no}`
      }
      if (op.bar !== undefined) throw rejected('a clef change needs its section', op.op)
      if (op.clef) track.clef = op.clef
      else delete track.clef
      return `track "${track.name}" (${track.id}): ${op.clef ?? 'clef chosen from its notes'}`
    }
    case 'setTrackTranspose': {
      const track = findTrack(doc, op.track)
      if (track.kind !== 'notes') throw rejected('only a notes track has a written key', op.op)
      if (DRUM_PRESETS.includes(track.instrument.preset))
        throw rejected("a drum voice's track has no written key", op.op)
      if (op.semitones) track.transpose = op.semitones
      else delete track.transpose
      return `track "${track.name}" (${track.id}): ${op.semitones ? `sounds ${op.semitones} semitones from where it is written` : 'written as it sounds'}`
    }
    case 'setTrackTab': {
      const track = findTrack(doc, op.track)
      if (track.kind !== 'notes' || DRUM_PRESETS.includes(track.instrument.preset))
        throw rejected('only a notes track that is not a drum voice has tablature', op.op)
      if (!op.strings) {
        delete track.tab
        for (const s of doc.sections)
          for (const bar of s.bars) for (const e of bar.notes[track.id] ?? []) delete e.strings
        return `track "${track.name}" (${track.id}): no tablature`
      }
      const strings = typeof op.strings === 'string' ? TAB_TUNINGS[op.strings] : op.strings
      track.tab = { strings: [...strings], ...(op.capo ? { capo: op.capo } : {}) }
      const names = strings.map(stringName).join(' ')
      return `track "${track.name}" (${track.id}): tablature on ${names}${op.capo ? `, capo ${op.capo}` : ''}`
    }
    case 'freezeTrack': {
      const track = findTrack(doc, op.track)
      try {
        const count = freezeTrack(doc, track.id)
        return `track "${track.name}" frozen into ${count} notes`
      } catch (error) {
        if (error instanceof FreezeError) throw rejected(error.message, op.op)
        throw error
      }
    }
  }
}

/**
 * Every written tempo (bar tempos, ramp targets, mid-bar tempos) times new ÷ old, rounded and
 * kept in 20–300 (format-ops.md, Song ops › setGlobal); returns how many changed.
 */
function scaleTempos(doc: MusicDoc, to: number): number {
  const from = doc.global.bpm
  // an old tempo outside the range (an imported 0) gives no ratio: the written tempos stay
  if (from === to || !(from >= BPM_RANGE.min && from <= BPM_RANGE.max)) return 0
  let changed = 0
  const scale = (bpm: number) => {
    const next = Math.min(BPM_RANGE.max, Math.max(BPM_RANGE.min, Math.round((bpm * to) / from)))
    if (next !== bpm) changed++
    return next
  }
  for (const section of doc.sections)
    for (const bar of section.bars) {
      if (bar.tempo !== undefined) bar.tempo = scale(bar.tempo)
      if (bar.ramp) bar.ramp.bpm = scale(bar.ramp.bpm)
      for (const change of bar.tempoAt ?? []) change.bpm = scale(change.bpm)
    }
  return changed
}

/** `setSectionMix {section, cutTails}` without a track: the section's own cut (format-ops.md). */
function sectionCut(section: Section, cut: boolean): string {
  if (cut) section.cutTails = true
  else {
    delete section.cutTails
    for (const [id, entry] of Object.entries(section.mix ?? {})) {
      delete entry.cutTails
      if (!Object.keys(entry).length) delete section.mix![id]
    }
    if (section.mix && !Object.keys(section.mix).length) delete section.mix
  }
  return `${section.name}: ${cut ? 'every track and the reverb tail cut at its start' : 'no tails cut'}`
}
