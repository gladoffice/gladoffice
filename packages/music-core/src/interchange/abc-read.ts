// SPDX-License-Identifier: Apache-2.0
/**
 * ABC 2.1 reader (docs/spec/music.md, Interchange › ABC): one tune's text into voices of
 * bars of timed items, with every pitch resolved. `abc-import.ts` turns them into a score.
 * Written from the standard (abcnotation.com, standard v2.1); no other parser's code.
 */
import {
  ARTICULATIONS,
  DYNAMICS,
  ornamentNeeds,
  type Bar,
  type NoteEvent,
  type TimeSig,
  type TrackClef,
} from '../model'
import {
  LETTERS,
  NATURAL,
  defaultUnit,
  parseAbcKey,
  parseAbcMeter,
  parseAbcTempo,
  parseFraction,
  transposition,
  abcClef,
  type AbcKey,
} from './abc-keys'
import { MAX_BARS } from '../file'

type ReportFn = (kind: 'dropped' | 'approximated', what: string, voice?: Voice) => void

/** One written note, chord or rest; `written` in ticks (fractional until checked). */
export interface Item {
  event: NoteEvent
  written: number
  grace?: boolean
  /** an `x` rest: a spacer that shows nothing */
  invisible?: boolean
  group?: Group
  chords?: string[]
  /** a tempo change at this place (a marker: no event) */
  tempo?: number
  /** the letter (0-6) and octave `pitch` was written with, for ornament auxiliaries */
  spell?: { letter: number; octave: number }
}
/** A tuplet `(p:q:r`: p notes in the time of q, over the next r notes. */
export interface Group {
  p: number
  q: number
  left: number
  members: Item[]
}
export interface VoiceBar {
  section: number
  /** overlay voices (`&`): index 0 is the voice itself */
  layers: Item[][]
  fields: Omit<Bar, 'notes' | 'key' | 'timeSig' | 'chords' | 'tempoAt' | 'partial'>
  key: string
  /** undefined: free meter */
  meter?: TimeSig
  /** a multi-measure rest bar: its rest fills whatever the bar's length is */
  measureRest?: boolean
}
export interface Voice {
  id: string
  name?: string
  /** the clef its V: field (or a tune's K:) names (Tracks › Clef) */
  clef?: TrackClef
  program?: number
  percussion?: boolean
  bars: VoiceBar[]
  /** reading state */
  key: AbcKey
  meter?: TimeSig
  free: boolean
  unit: number
  cur: VoiceBar
  layer: number
  barAcc: Map<string, number>
  tiedFrom: Map<string, number>
  last?: Item
  /** pending broken rhythm multiplier for the next item */
  broken?: number
  group?: Group
  decos: string[]
  chords: string[]
  words: string[]
  slurs: number[]
  slurStarts: number[]
  hairpinEnd: boolean
  ending?: number[]
  repeatStart: boolean
  lyricNotes: { item: Item; bar: VoiceBar }[]
  lyricBlock?: { notes: { item: Item; bar: VoiceBar }[]; verse: number }
}
export interface Section {
  label: string
  name?: string
}
export interface Tune {
  x?: number
  /** the clef the header's K: names: the voices' unless their V: names one */
  clef?: TrackClef
  title: string
  composer?: string
  bpm?: number
  key: AbcKey
  meter?: TimeSig
  free: boolean
  voices: Voice[]
  sections: Section[]
  /** header P: play order, as part labels */
  order?: string[]
}

const TICKS = 192
const close = (a: number, b: number) => Math.abs(a - b) < 1e-6
const BAR_FIELD_DECOS: Record<string, keyof VoiceBar['fields'] | 'jumpDc' | 'jumpDs'> = {
  segno: 'segno',
  coda: 'coda',
  'D.C.': 'jumpDc',
  dacapo: 'jumpDc',
  'D.S.': 'jumpDs',
  dalsegno: 'jumpDs',
  fine: 'fine',
  dacoda: 'toCoda',
  tocoda: 'toCoda',
}
/** A chord symbol (ABC 2.1 §4.18): root, quality, an optional bass. */
const CHORD = /^[A-G][#b]?(?:maj|min|dim|aug|sus|add|alt|m|M|[°ø+\-#b()]|\d)*(?:\/[A-G][#b]?)?$/
const DEFAULT_SHORTHANDS: Record<string, string> = {
  '.': 'staccato',
  '~': 'roll',
  H: 'fermata',
  L: 'accent',
  M: 'lowermordent',
  O: 'coda',
  P: 'uppermordent',
  S: 'segno',
  T: 'trill',
  u: 'upbow',
  v: 'downbow',
}
const INFORMATION: Record<string, string> = {
  A: 'area',
  B: 'book',
  D: 'discography',
  F: 'file URL',
  G: 'group',
  H: 'history',
  N: 'notes',
  O: 'origin',
  R: 'rhythm',
  S: 'source',
  Z: 'transcription',
  W: 'unaligned words',
}

/** Split a file into tunes: each starts at an X: line and ends at an empty line. */
export function splitTunes(text: string): { header: string[]; tunes: string[][] } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  const header: string[] = []
  const tunes: string[][] = []
  let current: string[] | undefined
  for (const line of lines) {
    if (/^X:/.test(line)) {
      current = [line]
      tunes.push(current)
    } else if (current) {
      if (!line.trim()) current = undefined
      else current.push(line)
    } else if (!tunes.length) header.push(line)
  }
  return { header, tunes }
}

/** A line without its comment: `%` outside quotes, unless escaped `\%`. */
function stripComment(line: string): string {
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '\\') i++
    else if (c === '"') quoted = !quoted
    else if (c === '%' && !quoted) return line.slice(0, i)
  }
  return line
}

/** Read one tune: header lines (file header first) and body lines. */
/** Notes a tune may hold: each costs about 1.2 KB once notated (MIDI's limit too). */
const MAX_ABC_NOTES = 200_000

export function readTune(fileHeader: string[], lines: string[], report: ReportFn): Tune {
  const tune: Tune = {
    title: '',
    key: parseAbcKey('C')!,
    free: false,
    voices: [],
    sections: [{ label: '' }],
  }
  let unit: number | undefined
  let inHeader = true
  let section = 0
  let titleCount = 0
  let notes = 0
  const midiDefault: { program?: number; percussion?: boolean } = {}
  const declared = new Map<string, { name?: string; clef?: TrackClef }>()
  const shorthands: Record<string, string> = { ...DEFAULT_SHORTHANDS }
  let voice: Voice | undefined
  let lastField = ''
  let inText = false

  const newBar = (v: Voice): VoiceBar => ({
    section,
    layers: [[]],
    fields: {},
    key: v.key.key,
    ...(v.meter && !v.free ? { meter: v.meter } : {}),
  })
  const makeVoice = (id: string): Voice => {
    const v: Voice = {
      id,
      ...(declared.get(id)?.name ? { name: declared.get(id)!.name } : {}),
      ...((declared.get(id)?.clef ?? tune.clef)
        ? { clef: declared.get(id)?.clef ?? tune.clef }
        : {}),
      ...midiDefault,
      bars: [],
      key: structuredClone(tune.key),
      ...(tune.meter ? { meter: tune.meter } : {}),
      free: tune.free,
      unit: unit ?? defaultUnit(tune.free ? undefined : tune.meter),
      cur: undefined as unknown as VoiceBar,
      layer: 0,
      barAcc: new Map(),
      tiedFrom: new Map(),
      decos: [],
      chords: [],
      words: [],
      slurs: [],
      slurStarts: [],
      hairpinEnd: false,
      repeatStart: false,
      lyricNotes: [],
    }
    v.cur = newBar(v)
    tune.voices.push(v)
    return v
  }
  const current = (): Voice => {
    if (voice) return voice
    const first = [...declared.keys()][0] ?? 'default'
    voice = tune.voices.find((v) => v.id === first) ?? makeVoice(first)
    return voice
  }
  const hasContent = (bar: VoiceBar) => bar.layers.some((l) => l.some((i) => i.tempo === undefined))

  /** End the voice's bar at a bar line (or a part change). */
  function closeBar(v: Voice): boolean {
    v.barAcc.clear()
    v.layer = 0
    v.last = undefined
    v.broken = undefined
    if (v.group) {
      v.group = undefined
    }
    if (!hasContent(v.cur)) return false
    // a score holds 4,096 bars a section: refused as it reads, before notating the rest
    if (v.bars.length >= MAX_BARS)
      throw new Error('ABC has more than 4,096 bars; split the tune before importing.')
    v.bars.push(v.cur)
    v.cur = newBar(v)
    if (v.ending) v.cur.fields.ending = [...v.ending]
    return true
  }

  function barLine(v: Voice, run: string, numbers: number[] | undefined) {
    const firstBar = run.indexOf('|')
    let endRepeat = 0
    let startRepeat: boolean
    if (firstBar < 0) {
      // "::" ends one repeat and starts the next
      endRepeat = run.length >= 2 ? 2 : 0
      startRepeat = run.length >= 2
    } else {
      const before = /^:*/.exec(run)![0].length
      const after = /:*$/.exec(run)![0].length
      if (before) endRepeat = before + 1
      startRepeat = after > 0
    }
    const closing =
      endRepeat > 0 || startRepeat || /\|\||\|\]|\[\|/.test(run) || numbers !== undefined
    const closed = closeBar(v)
    if (endRepeat) {
      void closed
      const target = v.bars.at(-1)
      if (target && target.section === v.cur.section) target.fields.repeatEnd = endRepeat
    }
    if (closing) {
      v.ending = undefined
      delete v.cur.fields.ending
    }
    if (startRepeat) v.cur.fields.repeatStart = true
    if (numbers) {
      v.ending = numbers
      v.cur.fields.ending = [...numbers]
    }
  }

  function setKey(v: Voice, text: string, mid: boolean) {
    const clef = abcClef(text)
    if (clef) v.clef = clef
    const key = parseAbcKey(text)
    const moved = transposition(text)
    if (moved) report('dropped', `clef transposition ${moved} not applied`, v)
    if (!key) return
    for (const note of key.notes) report('approximated', note, v)
    v.key = key
    if (!mid) v.cur.key = key.key
    else report('approximated', 'key change mid-bar moved to the next bar', v)
  }
  function setMeter(v: Voice, text: string, mid: boolean) {
    const meter = parseAbcMeter(text)
    if (!meter) {
      report('dropped', `meter M:${text.trim()}`, v)
      return
    }
    if (meter.note) report('approximated', meter.note, v)
    v.free = !meter.timeSig
    if (meter.timeSig) v.meter = meter.timeSig
    if (mid) report('approximated', 'time signature change mid-bar moved to the next bar', v)
    else if (v.free) delete v.cur.meter
    else v.cur.meter = v.meter
  }
  function setTempo(v: Voice, text: string) {
    const tempo = parseAbcTempo(text, v.unit)
    if (!tempo) {
      report('dropped', `tempo Q:${text.trim()}`, v)
      return
    }
    if (tempo.text) v.words.push(tempo.text)
    if (tempo.bpm === undefined) return
    let bpm = Math.round(tempo.bpm * 1000) / 1000
    if (bpm < 20 || bpm > 300) {
      report('approximated', `tempo ${bpm} clamped to 20–300 BPM`, v)
      bpm = Math.max(20, Math.min(300, bpm))
    }
    if (!hasContent(v.cur) && !v.bars.length && tune.bpm === undefined) tune.bpm = bpm
    else if (!hasContent(v.cur)) v.cur.fields.tempo = bpm
    else
      v.cur.layers[v.layer]!.push({
        event: { pitch: null, dur: { base: 4 } },
        written: 0,
        tempo: bpm,
      })
  }
  function setPart(label: string) {
    const name = label.trim()
    if (!name) return
    let index = tune.sections.findIndex((s, i) => i > 0 && s.label === name)
    if (index < 0) {
      tune.sections.push({ label: name })
      index = tune.sections.length - 1
    }
    for (const v of tune.voices) {
      if (v === voice) closeBar(v)
      if (!hasContent(v.cur)) v.cur.section = index
    }
    section = index
  }
  function setVoice(text: string, inBody: boolean) {
    const match = /^\s*(\S+)(.*)$/.exec(text)
    if (!match) return
    const id = match[1]!
    const props = match[2]!
    const name = /\b(?:name|nm)\s*=\s*(?:"([^"]*)"|(\S+))/.exec(props)
    const entry = declared.get(id) ?? {}
    if (name) entry.name = (name[1] ?? name[2])!.trim()
    const clef = abcClef(props)
    if (clef) entry.clef = clef
    declared.set(id, entry)
    const existing = tune.voices.find((v) => v.id === id)
    if (existing && name) existing.name = entry.name
    if (existing && clef) existing.clef = clef
    const moved = transposition(props)
    if (!inBody) {
      if (moved) report('dropped', `clef transposition ${moved} not applied`)
      return
    }
    voice = existing ?? makeVoice(id)
    if (moved) report('dropped', `clef transposition ${moved} not applied`, voice)
  }
  function directive(text: string) {
    const midi = /^MIDI\s+(\S+)\s*(.*)$/.exec(text)
    if (!midi) return
    const [, command, args] = midi
    const numbers = args!.trim().split(/\s+/).map(Number)
    const target = inHeader ? midiDefault : current()
    if (command === 'program' && numbers.length && numbers.every(Number.isInteger)) {
      const program = numbers.at(-1)!
      if (program >= 0 && program <= 127) target.program = program
    } else if (command === 'channel' && numbers[0] === 10) target.percussion = true
    else if (command !== 'channel') report('dropped', `MIDI directive %%MIDI ${command}`, voice)
  }

  function field(letter: string, value: string, body: boolean, inline: boolean) {
    const v = body ? current() : undefined
    const mid = !!v && hasContent(v.cur)
    switch (letter) {
      case 'X':
        if (!body && /^\s*\d+/.test(value)) tune.x = Number(/\d+/.exec(value)![0])
        return
      case 'T':
        if (!body) {
          if (titleCount++ === 0) tune.title = value.trim()
          else report('dropped', 'subtitle (T:)')
        } else if (tune.sections[section]!.name === undefined)
          tune.sections[section]!.name = value.trim()
        else report('dropped', 'section title (T:)', v)
        return
      case 'C':
        if (!body) tune.composer = [tune.composer, value.trim()].filter(Boolean).join('; ')
        return
      case 'L': {
        const value_ = parseFraction(value)
        if (value_ === undefined) report('dropped', `unit note length L:${value.trim()}`, v)
        else if (v) v.unit = value_
        else unit = value_
        return
      }
      case 'M':
        if (v) setMeter(v, value, mid)
        else {
          const meter = parseAbcMeter(value)
          if (!meter) report('dropped', `meter M:${value.trim()}`)
          else {
            if (meter.note) report('approximated', meter.note)
            tune.free = !meter.timeSig
            if (meter.timeSig) tune.meter = meter.timeSig
          }
        }
        return
      case 'Q':
        if (v) setTempo(v, value)
        else {
          const tempo = parseAbcTempo(value, unit ?? defaultUnit(tune.meter))
          if (tempo?.bpm !== undefined) {
            tune.bpm = Math.round(Math.max(20, Math.min(300, tempo.bpm)) * 1000) / 1000
            if (tune.bpm !== Math.round(tempo.bpm * 1000) / 1000)
              report('approximated', `tempo ${tempo.bpm} clamped to 20–300 BPM`)
          }
          if (tempo?.text) pendingTempoWords.push(tempo.text)
          if (!tempo) report('dropped', `tempo Q:${value.trim()}`)
        }
        return
      case 'K':
        if (v) setKey(v, value, mid)
        else {
          const key = parseAbcKey(value)
          const moved = transposition(value)
          if (moved) report('dropped', `clef transposition ${moved} not applied`)
          const clef = abcClef(value)
          if (clef) tune.clef = clef
          if (key) {
            for (const note of key.notes) report('approximated', note)
            tune.key = key
          }
        }
        return
      case 'P':
        if (body) setPart(value)
        else tune.order = expandOrder(value, report)
        return
      case 'V':
        setVoice(value, body)
        return
      case 'U': {
        const match = /^\s*(\S)\s*=\s*[!+](.*)[!+]\s*$/.exec(value)
        if (match) shorthands[match[1]!] = match[2]!
        return
      }
      case 'w':
        if (v) lyrics(v, value)
        return
      case 's':
        report('dropped', 'symbol line (s:)', v)
        return
      case 'm':
        report('dropped', 'macro (m:)', v)
        return
      case 'I':
      case 'r':
        return
      default:
        if (INFORMATION[letter] && !inline)
          report('dropped', `information field ${letter}: (${INFORMATION[letter]})`)
        else if (!inline) report('dropped', `field ${letter}:`)
    }
  }
  const pendingTempoWords: string[] = []

  // ── lyrics (ABC 2.1 §5.1) ──
  function lyrics(v: Voice, text: string) {
    if (!v.lyricBlock) {
      v.lyricBlock = { notes: v.lyricNotes, verse: 1 }
      v.lyricNotes = []
    } else v.lyricBlock.verse++
    const { notes, verse } = v.lyricBlock
    if (verse > 8) {
      report('dropped', 'lyric verse above 8', v)
      return
    }
    type Token = { syl: string; hyphen: boolean } | '_' | '*' | '-' | '|'
    const tokens: Token[] = []
    let syl = ''
    let open = false
    const flush = () => {
      if (open) tokens.push({ syl, hyphen: false })
      syl = ''
      open = false
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!
      if (c === '\\' && text[i + 1] === '-') {
        syl += '-'
        open = true
        i++
      } else if (c === '-') {
        if (open) {
          tokens.push({ syl, hyphen: true })
          syl = ''
          open = false
        } else tokens.push('-')
      } else if (c === '_' || c === '*' || c === '|') {
        flush()
        tokens.push(c)
      } else if (/\s/.test(c)) flush()
      else {
        syl += c === '~' ? ' ' : c
        open = true
      }
    }
    flush()
    let cursor = 0
    let inWord = false
    let lastLyric: NonNullable<NoteEvent['lyric']>[number] | undefined
    let leftover = false
    for (const token of tokens) {
      if (token === '|') {
        const prev = notes[cursor - 1]
        while (cursor < notes.length && prev && notes[cursor]!.bar === prev.bar) cursor++
        continue
      }
      const target = notes[cursor]
      if (!target) {
        if (token !== '-' && token !== '*') leftover = true
        continue
      }
      cursor++
      if (token === '_') {
        if (lastLyric) lastLyric.extend = true
        continue
      }
      if (token === '*' || token === '-') continue
      let textOut = token.syl
      if (textOut.length > 40) {
        report('approximated', 'lyric syllable cut to 40 characters', v)
        textOut = textOut.slice(0, 40)
      }
      if (!textOut.trim()) continue
      const syllabic = inWord
        ? token.hyphen
          ? 'middle'
          : 'end'
        : token.hyphen
          ? 'begin'
          : undefined
      inWord = token.hyphen
      lastLyric = {
        text: textOut,
        ...(verse > 1 ? { verse } : {}),
        ...(syllabic ? { syllabic } : {}),
      }
      const event = target.item.event
      event.lyric = [
        ...(event.lyric ?? []).filter((l) => (l.verse ?? 1) !== verse),
        lastLyric,
      ].sort((a, b) => (a.verse ?? 1) - (b.verse ?? 1))
    }
    if (leftover) report('dropped', 'lyric syllables with no note', v)
  }

  // ── music ──
  let spelled = { letter: 0, octave: 4 }
  function pitchOf(v: Voice, acc: string, letterChar: string, octaves: string): number {
    const letter = LETTERS.indexOf(letterChar.toUpperCase())
    let octave = letterChar === letterChar.toLowerCase() ? 5 : 4
    for (const c of octaves) octave += c === "'" ? 1 : -1
    const where = `${letter}:${octave}`
    spelled = { letter, octave }
    let alt: number
    if (acc) {
      if (acc.includes('/'))
        report('approximated', 'quarter-tone accidental written as a semitone', v)
      const sharps = (acc.match(/\^/g) ?? []).length
      const flats = (acc.match(/_/g) ?? []).length
      alt = sharps ? Math.min(2, sharps) : flats ? -Math.min(2, flats) : 0
      v.barAcc.set(where, alt)
    } else if (v.barAcc.has(where)) alt = v.barAcc.get(where)!
    else if (v.tiedFrom.has(where)) return v.tiedFrom.get(where)!
    else alt = v.key.alts[letter]!
    return (octave + 1) * 12 + NATURAL[letter]! + alt
  }

  /** Apply pending decorations, chord symbols and words to a new item. */
  function decorate(v: Voice, item: Item) {
    const e = item.event
    const art = new Set(e.art ?? [])
    for (const deco of v.decos) {
      const name = shorthands[deco] ?? deco
      const bar = BAR_FIELD_DECOS[name]
      if (bar) {
        if (bar === 'jumpDc') v.cur.fields.jump = 'dc'
        else if (bar === 'jumpDs') v.cur.fields.jump = 'ds'
        else (v.cur.fields as Record<string, unknown>)[bar] = true
        continue
      }
      if ((DYNAMICS as readonly string[]).includes(name)) {
        e.dyn = name as NoteEvent['dyn']
        continue
      }
      switch (name) {
        case 'staccato':
        case 'tenuto':
        case 'fermata':
          art.add(name)
          break
        case 'invertedfermata':
          art.add('fermata')
          break
        case 'accent':
        case 'emphasis':
        case '>':
          art.add('accent')
          break
        case 'wedge':
          art.add('staccatissimo')
          break
        case 'marcato':
        case '^':
          art.add('marcato')
          break
        case 'trill':
        case 'trill(':
          e.orn = { type: 'trill', ...(name === 'trill(' ? { line: true as const } : {}) }
          break
        case 'trill)':
          break
        case 'lowermordent':
        case 'mordent':
          e.orn = { type: 'mordent' }
          break
        case 'uppermordent':
        case 'pralltriller':
          e.orn = { type: 'invertedMordent' }
          break
        case 'turn':
          e.orn = { type: 'turn' }
          break
        case 'turnx':
          e.orn = { type: 'turn' }
          report('approximated', 'turn with a line through it written as a turn', v)
          break
        case 'invertedturn':
        case 'invertedturnx':
          e.orn = { type: 'invertedTurn' }
          break
        case 'arpeggio':
          e.arp = 'up'
          break
        case 'crescendo(':
        case '<(':
          e.hairpin = 'cresc'
          break
        case 'diminuendo(':
        case '>(':
          e.hairpin = 'dim'
          break
        case 'crescendo)':
        case '<)':
        case 'diminuendo)':
        case '>)':
          v.hairpinEnd = true
          break
        case 'ped':
          e.pedal = e.pedal === 'up' ? 'change' : 'down'
          break
        case 'ped-up':
          e.pedal = e.pedal === 'down' ? 'change' : 'up'
          break
        case '0':
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
          report('dropped', 'fingering', v)
          break
        case 'roll':
          report('dropped', 'roll', v)
          break
        default:
          report('dropped', `decoration !${name}!`, v)
      }
    }
    v.decos = []
    if (v.hairpinEnd && !e.hairpin) {
      e.hairpin = 'end'
      v.hairpinEnd = false
    } else if (v.hairpinEnd && e.hairpin) v.hairpinEnd = false
    if (e.orn && e.pitch !== null && item.spell) {
      // auxiliaries: the letters above and below, as the key and the bar spell them
      const { letter, octave } = item.spell
      const neighbour = (step: 1 | -1) => {
        const total = letter + step
        const l = (total + 7) % 7
        const o = octave + Math.floor(total / 7)
        return (o + 1) * 12 + NATURAL[l]! + (v.barAcc.get(`${l}:${o}`) ?? v.key.alts[l]!)
      }
      const needs = ornamentNeeds(e.orn.type)
      if (needs.upper) e.orn.upper = neighbour(1)
      if (needs.lower) e.orn.lower = neighbour(-1)
    }
    const arts = ARTICULATIONS.filter((a) => art.has(a))
    if (arts.length) e.art = arts
    if (e.pitch === null) {
      if (e.orn) report('dropped', 'ornament on a rest', v)
      if (e.arp) report('dropped', 'arpeggio on a rest', v)
      delete e.orn
      delete e.arp
    }
    if (v.chords.length) {
      item.chords = v.chords
      v.chords = []
    }
    const words = [...pendingTempoWords.splice(0), ...v.words.splice(0)]
    for (const word of words) {
      const lower = word.toLowerCase()
      if (lower === 'pizz.' || lower === 'pizzicato') e.tech = 'pizz'
      else if (lower === 'arco') e.tech = 'arco'
      else e.words = [...(e.words ?? []), word.slice(0, 120)].slice(0, 8)
    }
  }

  /** Place a new item in the current layer, with broken rhythm, tuplet and slurs. */
  function place(v: Voice, item: Item) {
    // refused before notating, as MIDI's limit (docs/spec/music.md, Interchange)
    if (++notes > MAX_ABC_NOTES)
      throw new Error('ABC has more than 200,000 notes; split the tune before importing.')
    const layer = v.cur.layers[v.layer]!
    if (item.grace) {
      layer.push(item)
      return
    }
    decorate(v, item)
    if (v.broken !== undefined) {
      item.written *= v.broken
      v.broken = undefined
    }
    if (v.slurStarts.length) {
      if (item.event.pitch !== null) {
        item.event.slur = { ...item.event.slur, start: v.slurStarts }
        v.slurStarts = []
      }
    }
    if (v.group) {
      item.group = v.group
      v.group.members.push(item)
      if (--v.group.left <= 0) v.group = undefined
    }
    layer.push(item)
    // tied pitches keep their spelling into the next note, across a bar line
    v.tiedFrom.clear()
    v.last = item
    if (v.layer === 0 && item.event.pitch !== null) v.lyricNotes.push({ item, bar: v.cur })
  }
  function tieLast(v: Voice) {
    const last = v.last
    if (!last || last.event.pitch === null) return
    last.event.tie = true
    rememberTies(v, last)
  }
  function rememberTies(v: Voice, item: Item) {
    v.tiedFrom.clear()
    const tied =
      item.event.tie === true
        ? [item.event.pitch!, ...(item.event.chord ?? [])]
        : Array.isArray(item.event.tie)
          ? item.event.tie
          : []
    for (const p of tied) {
      // the letter and octave the pitch was written with: the key's spelling of its letter
      for (let letter = 0; letter < 7; letter++)
        for (const alt of [-2, -1, 0, 1, 2]) {
          const natural = p - alt
          if (((natural % 12) + 12) % 12 !== NATURAL[letter]) continue
          const octave = Math.floor(natural / 12) - 1
          const where = `${letter}:${octave}`
          if ((v.barAcc.get(where) ?? v.key.alts[letter]) === alt) v.tiedFrom.set(where, p)
        }
    }
  }

  const NOTE = /^((?:\^\^|\^\/?|__|_\/?|=)?)([A-Ga-g])([,']*)(\d*(?:\/+\d*)*)/
  const REST = /^([zx])(\d*(?:\/+\d*)*)/
  function lengthOf(text: string): number {
    if (!text) return 1
    const match = /^(\d*)((?:\/+)?)(\d*)$/.exec(text)
    if (!match) {
      // "a/2/2" and other chains: each slash halves unless a number follows
      let value = 1
      const head = /^(\d*)/.exec(text)![1]
      if (head) value = Number(head)
      for (const part of text.slice(head!.length).split('/').slice(1))
        value /= part ? Number(part) : 2
      return value
    }
    const num = match[1] ? Number(match[1]) : 1
    const slashes = match[2]!.length
    if (!slashes) return num
    if (match[3]) return num / Number(match[3]) / 2 ** (slashes - 1)
    return num / 2 ** slashes
  }

  function readMusic(line: string, v0: Voice) {
    let v = v0
    let i = 0
    const s = line
    while (i < s.length) {
      const c = s[i]!
      const rest = s.slice(i)
      if (/\s/.test(c) || c === '`' || c === '\\') {
        i++
        continue
      }
      if (c === '"') {
        const end = s.indexOf('"', i + 1)
        const text = end < 0 ? s.slice(i + 1) : s.slice(i + 1, end)
        i = end < 0 ? s.length : end + 1
        symbol(v, text)
        continue
      }
      if (c === '!' || (c === '+' && /^\+[^\s+]+\+/.test(rest))) {
        const end = s.indexOf(c, i + 1)
        if (end < 0) {
          i++
          continue
        }
        v.decos.push(s.slice(i + 1, end))
        i = end + 1
        continue
      }
      if (c === '.' && s[i + 1] === '(') {
        i++
        continue
      }
      if (c === '.' && s[i + 1] === '|') {
        i++
        continue
      }
      if (c === '[' && /^\[[A-Za-z]:/.test(rest)) {
        const end = s.indexOf(']', i)
        const body = end < 0 ? s.slice(i + 1) : s.slice(i + 1, end)
        i = end < 0 ? s.length : end + 1
        field(body[0]!, body.slice(2), true, true)
        v = current()
        continue
      }
      if (c === '[' && /^\[\d/.test(rest)) {
        const match = /^\[([\d,\-\s]+)/.exec(rest)!
        i += match[0].length
        barLine(v, '', endingNumbers(match[1]!))
        continue
      }
      if (c === '|' || c === ':' || (c === '[' && s[i + 1] === '|')) {
        let run = ''
        while (i < s.length) {
          const ch = s[i]!
          if (ch === ':' || ch === '|') run += ch
          else if (ch === ']' && run.includes('|')) run += ch
          else if (ch === '[' && s[i + 1] === '|') run += ch
          else break
          i++
        }
        let numbers: number[] | undefined
        const ending = /^\[?(\d[\d,-]*)/.exec(s.slice(i))
        if (ending && run.includes('|')) {
          numbers = endingNumbers(ending[1]!)
          i += ending[0].length
        }
        if (v.decos.length) {
          // decorations before a bar line: navigation belongs to the bar that ends here
          const kept: string[] = []
          for (const d of v.decos) {
            const name = shorthands[d] ?? d
            const bar = BAR_FIELD_DECOS[name]
            if (bar === 'jumpDc') v.cur.fields.jump = 'dc'
            else if (bar === 'jumpDs') v.cur.fields.jump = 'ds'
            else if (bar) (v.cur.fields as Record<string, unknown>)[bar] = true
            else kept.push(d)
          }
          v.decos = kept
        }
        barLine(v, run, numbers)
        continue
      }
      if (c === '(' && /^\(\d/.test(rest)) {
        const match = /^\((\d+)(?::(\d*))?(?::(\d*))?/.exec(rest)!
        i += match[0].length
        const p = Number(match[1])
        const compound = !!v.meter && v.meter[1] === 8 && v.meter[0] % 3 === 0 && v.meter[0] > 3
        const defaults: Record<number, number> = { 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }
        const q = match[2] ? Number(match[2]) : (defaults[p] ?? (compound ? 3 : 2))
        const r = match[3] ? Number(match[3]) : p
        if (p >= 2 && q >= 1) v.group = { p, q, left: r, members: [] }
        else report('dropped', `tuplet (${match[0].slice(1)}`, v)
        continue
      }
      if (c === '(') {
        const free = [...Array(16).keys()].map((k) => k + 1).find((k) => !v.slurs.includes(k))
        if (free) {
          v.slurs.push(free)
          v.slurStarts.push(free)
        }
        i++
        continue
      }
      if (c === ')') {
        const number = v.slurs.pop()
        if (number !== undefined) {
          const pending = v.slurStarts.indexOf(number)
          if (pending >= 0) v.slurStarts.splice(pending, 1)
          else if (v.last && v.last.event.pitch !== null) {
            const slur = v.last.event.slur ?? {}
            v.last.event.slur = { ...slur, end: [...(slur.end ?? []), number] }
          }
        }
        i++
        continue
      }
      if (c === '&') {
        v.layer++
        v.cur.layers[v.layer] ??= []
        v.last = undefined
        v.broken = undefined
        v.group = undefined
        i++
        continue
      }
      if (c === '-') {
        tieLast(v)
        i++
        continue
      }
      if (c === '>' || c === '<') {
        const run = /^[<>]+/.exec(rest)![0]
        i += run.length
        const n = Math.min(3, run.length)
        const short = 1 / 2 ** n
        const long = 2 - short
        if (v.last && !v.last.grace) {
          v.last.written *= c === '>' ? long : short
          v.broken = c === '>' ? short : long
        }
        continue
      }
      if (c === '{') {
        const end = s.indexOf('}', i)
        const body = end < 0 ? s.slice(i + 1) : s.slice(i + 1, end)
        i = end < 0 ? s.length : end + 1
        graces(v, body)
        continue
      }
      if (c === '[') {
        const end = s.indexOf(']', i)
        if (end < 0) {
          report('dropped', 'unclosed chord', v)
          i = s.length
          continue
        }
        const after = /^(\d*(?:\/+\d*)*)/.exec(s.slice(end + 1))![1]!
        chord(v, s.slice(i + 1, end), after)
        i = end + 1 + after.length
        continue
      }
      const note = NOTE.exec(rest)
      if (note) {
        i += note[0].length
        const pitch = pitchOf(v, note[1]!, note[2]!, note[3]!)
        const item: Item = {
          event: { pitch, dur: { base: 4 } },
          written: TICKS * v.unit * lengthOf(note[4]!),
          spell: spelled,
        }
        place(v, item)
        if (s[i] === '-') {
          tieLast(v)
          i++
        }
        continue
      }
      const restMatch = REST.exec(rest)
      if (restMatch) {
        i += restMatch[0].length
        place(v, {
          event: { pitch: null, dur: { base: 4 } },
          written: TICKS * v.unit * lengthOf(restMatch[2]!),
          ...(restMatch[1] === 'x' ? { invisible: true } : {}),
        })
        continue
      }
      const multi = /^([ZX])(\d*)/.exec(rest)
      if (multi) {
        i += multi[0].length
        const count = multi[2] ? Number(multi[2]) : 1
        if (hasContent(v.cur)) closeBar(v)
        for (let k = 0; k < count; k++) {
          if (k) closeBar(v)
          v.cur.measureRest = true
          place(v, { event: { pitch: null, dur: { base: 1 } }, written: 0 })
        }
        continue
      }
      if (c === 'y') {
        i += /^y\d*/.exec(rest)![0].length
        continue
      }
      const shorthand = shorthands[c]
      if (shorthand) {
        v.decos.push(c)
        i++
        continue
      }
      report('dropped', `unrecognized ABC text "${c}"`, v)
      i++
    }
  }

  function symbol(v: Voice, text: string) {
    const placement = /^[\^_<>@]/.test(text)
    if (placement) {
      if (text.slice(1).trim()) v.words.push(text.slice(1).trim())
      return
    }
    const clean = text.replace(/♯/g, '#').replace(/♭/g, 'b').trim()
    if (/^\(.*\)$/.test(clean)) {
      report('dropped', `alternative chord symbol ${clean}`, v)
      return
    }
    if (/^N\.?C\.?$/i.test(clean)) v.chords.push('N.C.')
    else if (CHORD.test(clean) && clean.length <= 32) v.chords.push(clean)
    else if (clean) v.words.push(clean)
  }

  function graces(v: Voice, body: string) {
    let text = body.trim()
    const kind: NoteEvent['grace'] = text.startsWith('/') ? 'acciaccatura' : 'appoggiatura'
    if (text.startsWith('/')) text = text.slice(1)
    const pattern =
      /(\[[^\]]*\])(\d*(?:\/+\d*)*)|((?:\^\^|\^|__|_|=)?[A-Ga-g][,']*)(\d*(?:\/+\d*)*)|(\S)/g
    for (const m of text.matchAll(pattern)) {
      let pitches: number[] = []
      let len: string
      if (m[1]) {
        for (const n of m[1].slice(1, -1).matchAll(/((?:\^\^|\^|__|_|=)?)([A-Ga-g])([,']*)/g))
          pitches.push(pitchOf(v, n[1]!, n[2]!, n[3]!))
        len = m[2]!
      } else if (m[3]) {
        const n = /^((?:\^\^|\^|__|_|=)?)([A-Ga-g])([,']*)$/.exec(m[3])!
        pitches = [pitchOf(v, n[1]!, n[2]!, n[3]!)]
        len = m[4]!
      } else continue
      pitches = [...new Set(pitches)].sort((a, b) => a - b)
      if (!pitches.length) continue
      if (++notes > MAX_ABC_NOTES)
        throw new Error('ABC has more than 200,000 notes; split the tune before importing.')
      v.cur.layers[v.layer]!.push({
        event: {
          pitch: pitches[0]!,
          ...(pitches.length > 1 ? { chord: pitches.slice(1) } : {}),
          dur: { base: 4 },
          grace: kind,
        },
        written: TICKS * v.unit * lengthOf(len),
        grace: true,
      })
    }
  }

  function chord(v: Voice, body: string, after: string) {
    const pitches: number[] = []
    const spells = new Map<number, { letter: number; octave: number }>()
    const tied: number[] = []
    let first: number | undefined
    let differ = false
    let rest = body
    while (rest.length) {
      const m = NOTE.exec(rest)
      if (!m) {
        const c = rest[0]!
        if (c === '!' || c === '+') {
          const end = rest.indexOf(c, 1)
          if (end > 0) {
            v.decos.push(rest.slice(1, end))
            rest = rest.slice(end + 1)
            continue
          }
        } else if (c === '"') {
          const end = rest.indexOf('"', 1)
          symbol(v, end > 0 ? rest.slice(1, end) : rest.slice(1))
          rest = end > 0 ? rest.slice(end + 1) : ''
          continue
        } else if (shorthands[c] && c !== '-') v.decos.push(c)
        else if (c !== ' ' && c !== '-')
          report('dropped', `unrecognized ABC text "${c}" in a chord`, v)
        rest = rest.slice(1)
        continue
      }
      const pitch = pitchOf(v, m[1]!, m[2]!, m[3]!)
      spells.set(pitch, spelled)
      const len = lengthOf(m[4]!)
      if (first === undefined) first = len
      else if (!close(first, len)) differ = true
      pitches.push(pitch)
      rest = rest.slice(m[0].length)
      if (rest[0] === '-') {
        tied.push(pitch)
        rest = rest.slice(1)
      }
    }
    if (!pitches.length) return
    if (differ)
      report('approximated', 'chord notes of different lengths take the first note’s length', v)
    const sorted = [...new Set(pitches)].sort((a, b) => a - b)
    const event: NoteEvent = {
      pitch: sorted[0]!,
      ...(sorted.length > 1 ? { chord: sorted.slice(1) } : {}),
      dur: { base: 4 },
    }
    const ties = [...new Set(tied)].sort((a, b) => a - b)
    if (ties.length) event.tie = ties.length === sorted.length ? true : ties
    const item: Item = {
      event,
      written: TICKS * v.unit * (first ?? 1) * lengthOf(after),
      spell: spells.get(sorted[0]!)!,
    }
    place(v, item)
    if (ties.length) rememberTies(v, item)
  }

  // ── lines: the file header's fields apply to every tune ──
  for (const raw of fileHeader) {
    if (raw.startsWith('%%')) directive(raw.slice(2).trim())
    const match = /^([LMQUVIPC]):(.*)$/.exec(stripComment(raw))
    if (match) field(match[1]!, match[2]!, false, false)
  }
  for (const raw of lines) {
    if (/^%%begintext/.test(raw)) inText = true
    if (inText) {
      if (/^%%endtext/.test(raw)) inText = false
      continue
    }
    if (raw.startsWith('%%')) {
      directive(raw.slice(2).trim())
      continue
    }
    let line = stripComment(raw)
    if (!line.trim()) continue
    // in the body only body fields: "A:" there would be music
    const fieldMatch = (inHeader ? /^([A-Za-z+]):(.*)$/ : /^([IKLMmNPQRrsTUVWw+]):(.*)$/).exec(line)
    if (fieldMatch) {
      const value = fieldMatch[2]!
      let letter = fieldMatch[1]!
      if (letter === '+') {
        // continuation of the previous field
        letter = lastField
        if (letter === 'w') field('w', value!, !inHeader, false)
        continue
      }
      lastField = letter!
      if (inHeader && letter === 'K') {
        field('K', value!, false, false)
        inHeader = false
        continue
      }
      if (letter !== 'w' && voice?.lyricBlock) voice.lyricBlock = undefined
      field(letter!, value!, !inHeader, false)
      continue
    }
    if (inHeader) {
      // music before K: the header ends here
      inHeader = false
      report('approximated', 'music before the K: field')
    }
    const v = current()
    if (v.lyricBlock) v.lyricBlock = undefined
    line = line.replace(/\\\s*$/, '')
    readMusic(line, v)
  }
  for (const v of tune.voices) {
    if (v.group) report('approximated', 'unfinished tuplet flattened to notation grid', v)
    closeBar(v)
  }
  if (inHeader) throw new Error('ABC: the tune has no K: field')
  return tune
}

function endingNumbers(text: string): number[] {
  const out = new Set<number>()
  for (const part of text.split(',')) {
    const range = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part)
    if (!range) continue
    const from = Number(range[1])
    const to = range[2] ? Number(range[2]) : from
    for (let k = from; k <= to && k <= 16; k++) if (k >= 1) out.add(k)
  }
  return [...out].sort((a, b) => a - b)
}

/** A header P: play order: "AABB", "A2B", "(AB)3C", "A.B.A". */
function expandOrder(text: string, report: ReportFn): string[] {
  let i = 0
  const s = text.replace(/[\s.]/g, '')
  const group = (): string[] => {
    const out: string[] = []
    while (i < s.length && s[i] !== ')') {
      let unit: string[]
      if (s[i] === '(') {
        i++
        unit = group()
        i++
      } else if (/[A-Za-z]/.test(s[i]!)) unit = [s[i++]!]
      else {
        report('dropped', `play order symbol "${s[i]}" in P:`)
        i++
        continue
      }
      const count = /^\d+/.exec(s.slice(i))
      const times = count ? Number(count[0]) : 1
      if (count) i += count[0].length
      for (let k = 0; k < times; k++) out.push(...unit)
    }
    return out
  }
  return group()
}
