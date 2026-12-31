// SPDX-License-Identifier: Apache-2.0
/**
 * A MuseScore score (`.mscz`, `.mscx`) as the MusicXML tree the importer reads
 * (docs/spec/music/interchange.md, MuseScore). Written from score files and their MusicXML
 * exports alone, never from MuseScore's source.
 */
import { parseKey } from '../theory'
import { writtenKey, writtenName } from '../written-key'
import { keyShift } from './musicxml-directions'
import { child, children, descendants, readXml, value, type Xml } from './musicxml-xml'
import type { ImportOptions, ImportResult, InterchangeNote } from './report'
import { importScore } from './musicxml-import'
import {
  ACCIDENTALS,
  ARTICULATIONS,
  BAR_STYLES,
  CREATORS,
  DIVISIONS,
  GLYPHS,
  GRACES,
  GRACES_AFTER,
  LAYOUT,
  OCTAVES,
  ORNAMENTS,
  TECHNICAL,
  WHOLE,
  clef,
  clefName,
  drumName,
  el,
  fraction,
  harmony,
  hidden,
  jumpMark,
  leaf,
  plainTexts,
  positions,
  tempoWords,
  words,
  writtenTicks,
} from './mscx-parts'
import { TEMPO_FACTOR } from './musicxml-tempo'
import { MAJOR_KEYS } from './musicxml-written'

/** Where a line starts. */
interface Start {
  type: string
  start: number
  staff: number
}
const same = (a: Start, b: Start) =>
  a.type === b.type && a.staff === b.staff && Math.abs(a.start - b.start) < 2
interface Ratio {
  n: number
  m: number
  type: string
  begun: boolean
}

const sigName = (sig: Xml) => `${value(sig, 'sigN')}/${value(sig, 'sigD')}`
/** how many times as fast as the score's a time signature's staff runs */
const stretch = (sig: Xml) =>
  (Number(value(sig, 'stretchN')) || 1) / (Number(value(sig, 'stretchD')) || 1)
/** a bar's length as a meter of quarters, or of the longest shorter note that fits */
const meterOf = (ticks: number) => {
  let type = 4
  while (type < 64 && Math.abs(((ticks * type) / WHOLE) % 1) > 1e-6) type *= 2
  return `${Math.round((ticks * type) / WHOLE)}/${type}`
}
interface MscxScore {
  score: Xml
  report: InterchangeNote[]
}

/** A score from the text of a MuseScore file (`.mscx`). */
export function importMscx(text: string, options: ImportOptions = {}): ImportResult {
  const { score, report } = musicXmlFromMscx(readXml(plainTexts(text)))
  const result = importScore(score, options)
  return { ...result, report: [...report, ...result.report] }
}

/** The score of a parsed `.mscx` (its texts already plain), as `score-partwise`. */
function musicXmlFromMscx(root: Xml): MscxScore {
  const source = child(root, 'Score')
  if (root.name !== 'museScore' || !source) throw new Error('MuseScore: no score in this file')
  if (!(parseFloat(root.attrs.version ?? '') >= 3))
    throw new Error(
      'MuseScore: this file is of MuseScore 2 or older. Open it in MuseScore 3 or later and save it again.',
    )
  const report: InterchangeNote[] = []
  const seen = new Set<string>()
  const note = (kind: InterchangeNote['kind'], part: string, mi: number, what: string) => {
    const key = `${part}:${mi}:${what}`
    if (!seen.has(key)) report.push({ kind, part, measure: mi + 1, what })
    seen.add(key)
  }

  const bodies = children(source, 'Staff').map((staff) =>
    // a multimeasure rest stands beside the bars it draws as one
    children(staff, 'Measure').filter((m) => !child(m, 'multiMeasureRest')),
  )
  const first = bodies.reduce((a, b) => (b.length > a.length ? b : a), bodies[0] ?? [])
  if (!first.length) throw new Error('MuseScore: score has no measures')

  /** where each measure starts, and its length in ticks */
  const starts: number[] = []
  const lengths: number[] = []
  /** the score's own time signatures, by measure; a staff's local one tells what it stands beside */
  const meters = new Map<number, string>()
  let meter = WHOLE
  for (const [mi, measure] of first.entries()) {
    const written = bodies.flatMap((m) => (m[mi] ? descendants(m[mi], 'TimeSig').slice(0, 1) : []))
    const sig = written.find((s) => stretch(s) === 1) ?? written[0]
    const length = sig && fraction(sigName(sig)) / stretch(sig)
    if (length && (stretch(sig) === 1 || Math.abs(length - meter) > 1 || !mi)) {
      meter = length
      meters.set(mi, stretch(sig) === 1 ? sigName(sig) : meterOf(length))
    }
    starts.push((starts.at(-1) ?? 0) + (lengths.at(-1) ?? 0))
    lengths.push(measure.attrs.len ? fraction(measure.attrs.len) : meter)
  }
  /** each staff's own meter where it runs beside the score's: 12/8 in a 4/4 bar is 3 in the time of 2 */
  const local = bodies.map((measures) => {
    let own: { n: number; m: number; name: string } | undefined
    return measures.map((measure) => {
      const sig = descendants(measure, 'TimeSig')[0]
      if (sig) {
        const n = Number(value(sig, 'stretchN')) || 1
        const m = Number(value(sig, 'stretchD')) || 1
        own = n === m ? undefined : { n, m, name: sigName(sig) }
      }
      return own
    })
  })
  const speed = (staff: number, mi: number) => {
    const own = local[staff]?.[mi]
    return own ? own.n / own.m : 1
  }
  /** A spanner's other end: `<location>` counts whole measures, then a fraction of a whole. */
  const elsewhere = (mi: number, at: number, end: Xml): number => {
    const to = child(end, 'location')
    const measure = Math.max(0, Math.min(starts.length - 1, mi + Number(value(to, 'measures'))))
    return Math.round(starts[measure]! + at + fraction(value(to, 'fractions') || '0'))
  }

  const parts = children(source, 'Part')
  let staffNo = 0
  const plans = parts.map((part, i) => {
    const instrument = child(part, 'Instrument')
    const staves = children(part, 'Staff')
    const from = staffNo
    staffNo += staves.length
    const drums =
      value(instrument, 'useDrumset') === '1' ||
      staves.some((s) => child(s, 'StaffType')?.attrs.group === 'percussion')
    return {
      id: `P${i + 1}`,
      name: words(instrument, 'longName') || words(part, 'trackName') || `Part ${i + 1}`,
      instrument,
      staves,
      from,
      drums,
      transpose: drums ? 0 : Number(value(instrument, 'transposeChromatic')) || 0,
    }
  })

  /** the concert key from each measure on, where one is written: fifths */
  const keys = new Map<number, number>()
  for (const plan of [...plans].sort((a, b) => Number(!!a.transpose) - Number(!!b.transpose)))
    bodies[plan.from]?.forEach((measure, mi) => {
      const key = keys.has(mi) ? undefined : descendants(measure, 'KeySig')[0]
      if (!key) return
      const concert = value(key, 'concertKey')
      const written = Number(value(key, 'accidental')) || 0
      const fifths = concert ? Number(concert) : written + keyShift(written, plan.transpose)
      keys.set(mi, Math.max(-7, Math.min(7, fifths || 0)))
    })

  /** the octave lines of each staff: its notes are stored as they are written under them */
  const octaves = bodies.map((measures, staff) =>
    measures.flatMap((measure, mi) =>
      children(measure, 'voice').flatMap((voice) => {
        const at = positions(voice, speed(staff, mi))
        return children(voice, 'Spanner').flatMap((node) => {
          const next = node.attrs.type === 'Ottava' && child(node, 'next')
          const up = OCTAVES[value(child(node, 'Ottava'), 'subtype')]
          if (!next || !up) return []
          return [{ from: starts[mi]! + at.get(node)!, to: elsewhere(mi, at.get(node)!, next), up }]
        })
      }),
    ),
  )

  /** endings by the measures they start and stop in; repeats and jumps, written in the first part */
  const endings = new Map<number, { start?: string; stop?: string }>()

  const partXml = plans.map((plan) => {
    const measures: Xml[] = []
    const open: (Start & { number: number })[] = []
    /** slurs that end on a staff written before the one they start on */
    const early: (Start & { attrs: Record<string, string> })[] = []
    /** the numbers of the open crescendo lines written with dashes */
    const dashed = new Set<string>()
    /** arpeggios that reach other voices, by voice (four a staff) and time */
    const rolled = new Map<string, Xml>()
    const lastNote = new Map<string, Xml>()
    let key = parseKey('C major')!
    let written = key

    /** Starts a slur, wedge or other spanner here, or ends the one that started there. */
    const span = (
      type: string,
      node: Xml,
      mi: number,
      at: number,
      staff: number,
    ): Record<string, string>[] => {
      const out: Record<string, string>[] = []
      const prev = child(node, 'prev')
      if (prev) {
        const from = {
          type,
          start: elsewhere(mi, at, prev),
          staff: staff + Number(value(child(prev, 'location'), 'staves')),
        }
        const i = open.findIndex((o) => same(o, from))
        if (i >= 0) out.push({ type: 'stop', number: String(open.splice(i, 1)[0]!.number) })
        else if (type === 'Slur') {
          const attrs = { type: 'stop', number: '16' }
          early.push({ ...from, attrs })
          out.push(attrs)
        }
      }
      if (child(node, 'next')) {
        const used = open.filter((o) => o.type === type).map((o) => o.number)
        let number = 1
        while (used.includes(number)) number++
        const from = { type, start: Math.round(starts[mi]! + at), staff }
        const i = early.findIndex((o) => same(o, from))
        if (i >= 0) early.splice(i, 1)[0]!.attrs.number = String(number)
        else open.push({ ...from, number })
        out.push({ type: 'start', number: String(number) })
      }
      return out
    }

    const stream = (voiceNode: Xml, mi: number, staff: number, voice: number): Xml[] => {
      const out: Xml[] = []
      const voiceId = String(staff * 4 + voice + 1)
      const lost = (what: string) => note('dropped', plan.name, mi, what)
      let at = 0
      const ratios: Ratio[] = []
      const own = local[plan.from + staff]?.[mi]
      if (own) {
        ratios.push({ n: own.n, m: own.m, type: '', begun: true })
        note('approximated', plan.name, mi, `the staff's own meter ${own.name} written as tuplets`)
      }
      /** what the next chord takes: marks written before it */
      const notations: Xml[] = []
      let after: Xml[] = []
      let tremoloStop: number | undefined
      const last = () => lastNote.get(`${staff}:${voice}`)
      /** Adds a mark to a note already written. */
      const mark = (to: Xml | undefined, group: string | null, item: Xml) => {
        if (!to) return
        let list = child(to, 'notations')
        if (!list) to.children.push((list = el('notations')))
        if (group) {
          let inner = child(list, group)
          if (!inner) list.children.push((inner = el(group)))
          inner.children.push(item)
        } else list.children.push(item)
      }
      const move = (ticks: number) => {
        if (!ticks) return
        out.push(el(ticks > 0 ? 'forward' : 'backup', {}, leaf('duration', Math.abs(ticks))))
        at += ticks
      }
      const direction = (types: Xml[], sound?: Record<string, string>) =>
        out.push(
          el(
            'direction',
            {},
            ...types.map((t) => el('direction-type', {}, t)),
            leaf('staff', staff + 1),
            !!sound && el('sound', sound),
          ),
        )
      const text = (node: Xml) => {
        const content = words(node)
        // a hidden "arco" still ends the pizzicato
        if (content && (!hidden(node) || child(node, 'channelSwitch')))
          direction([leaf('words', content)])
      }

      const spanner = (node: Xml) => {
        const type = node.attrs.type ?? ''
        const body = child(node, type)
        if (type === 'Volta') {
          const next = child(child(node, 'next'), 'location')
          if (!next || plan.from + staff > 0) return
          const numbers = value(body, 'endings').replace(/\s/g, '') || '1'
          const stop = mi + Math.max(1, Number(value(next, 'measures')) || 1) - 1
          endings.set(mi, { ...endings.get(mi), start: numbers })
          endings.set(stop, { ...endings.get(stop), stop: numbers })
          return
        }
        if (type === 'GradualTempoChange') {
          const content = words(body, 'beginText')
          const factor = value(body, 'tempoChangeFactor')
          for (const attrs of span(type, node, mi, at, staff)) {
            // beside the numbers of the crescendos' dashes
            const dashes = el('dashes', { ...attrs, number: String(Number(attrs.number) + 8) })
            if (attrs.type === 'stop') direction([dashes])
            else if (content)
              direction([leaf('words', content, factor ? { [TEMPO_FACTOR]: factor } : {}), dashes])
          }
          return
        }
        if (!['HairPin', 'Pedal', 'Ottava', 'Trill', 'TextLine'].includes(type)) {
          if (body) lost(`${type || 'unnamed'} line`)
          return
        }
        const kind = value(body, 'subtype')
        if (hidden(body)) {
          lost(`hidden ${type}`)
          return
        }
        for (const attrs of span(type, node, mi, at, staff)) {
          const stop = attrs.type === 'stop'
          if (type === 'Pedal') {
            direction([el('pedal', attrs)])
            // a pedal that ends where the next starts ends first, whichever the file has first
            const before = out.at(-2)
            if (stop && child(child(before, 'direction-type'), 'pedal')?.attrs.type === 'start')
              out.push(...out.splice(-2).reverse())
          } else if (type === 'Trill') {
            if (stop) mark(last(), 'ornaments', el('wavy-line', attrs))
            else {
              const sign = descendants(body!, 'Accidental')[0]
              const accidental = ACCIDENTALS[value(sign, 'subtype')]
              notations.push(
                el(
                  'ornaments',
                  {},
                  el('trill-mark'),
                  el('wavy-line', attrs),
                  !!accidental && leaf('accidental-mark', accidental),
                ),
              )
            }
          } else if (type === 'Ottava') {
            const up = OCTAVES[kind] ?? 12
            direction([
              el('octave-shift', {
                ...attrs,
                type: stop ? 'stop' : up < 0 ? 'up' : 'down',
                size: Math.abs(up) > 12 ? '15' : '8',
              }),
            ])
          } else if (type === 'TextLine') {
            const content = !stop && words(body, 'beginText')
            if (content) direction([leaf('words', content)])
          } else if (stop) direction([el(dashed.delete(attrs.number!) ? 'dashes' : 'wedge', attrs)])
          else if (kind === '2' || kind === '3') {
            const line = value(body, 'lineVisible') !== '0'
            if (line) dashed.add(attrs.number!)
            direction([
              leaf('words', words(body, 'beginText') || (kind === '2' ? 'cresc.' : 'dim.')),
              ...(line ? [el('dashes', attrs)] : []),
            ])
          } else
            direction([el('wedge', { ...attrs, type: kind === '1' ? 'diminuendo' : 'crescendo' })])
        }
      }

      /** A chord or rest as its notes. */
      const chord = (node: Xml) => {
        const now = starts[mi]! + at
        const octave = octaves[plan.from + staff]!.find((o) => o.from <= now + 1 && now < o.to - 1)
        const grace = node.children.find((c) => GRACES.includes(c.name))?.name
        const late = node.children.find((c) => GRACES_AFTER.includes(c.name))?.name
        const type = value(node, 'durationType')
        const dots = Number(value(node, 'dots')) || 0
        const [n, m] = ratios.reduce(([a, b], r) => [a * r.n, b * r.m], [1, 1])
        const ticks = (writtenTicks(node) * m) / n
        const pair = children(node, 'TremoloTwoChord')
          .concat(children(node, 'Tremolo'))
          .map((t) => value(t, 'subtype'))
          .find((t) => t.startsWith('c'))
        const strokes = (name: string) => Math.log2(Number(/\d+/.exec(name)?.[0] ?? 32)) - 2
        const two = pair !== undefined || tremoloStop !== undefined
        const own: Xml[] = grace || late ? [] : notations.splice(0)
        const ornaments: Xml[] = []
        if (two && !grace && !late) {
          ornaments.push(
            leaf('tremolo', pair ? strokes(pair) : tremoloStop!, { type: pair ? 'start' : 'stop' }),
          )
          tremoloStop = pair && tremoloStop === undefined ? strokes(pair) : undefined
        }
        // the ends first, so that their numbers are free for the starts
        const slurs = children(node, 'Spanner').filter((c) => c.attrs.type === 'Slur')
        for (const c of [
          ...slurs.filter((c) => child(c, 'prev')),
          ...slurs.filter((c) => !child(c, 'prev')),
        ])
          for (const attrs of span('Slur', c, mi, at, staff)) own.push(el('slur', attrs))
        for (const c of node.children) {
          if (slurs.includes(c)) continue
          if (hidden(c)) {
            lost(`hidden ${value(c, 'subtype') || c.name}`)
            continue
          }
          if (c.name === 'Spanner') spanner(c)
          else if (c.name === 'Articulation') {
            const name = value(c, 'subtype')
            const marks = ARTICULATIONS.filter(([re]) => re.test(name)).map(([, to]) => el(to))
            const below = /Below$/.test(name)
            if (marks.length) {
              for (const a of marks)
                if (a.name === 'strong-accent') a.attrs.type = below ? 'down' : 'up'
              own.push(el('articulations', {}, ...marks))
            } else if (ORNAMENTS[name]) ornaments.push(el(ORNAMENTS[name]!))
            else if (TECHNICAL[name]) own.push(el('technical', {}, el(TECHNICAL[name]!)))
            else if (/^fermata/.test(name)) own.push(el('fermata'))
            else lost(name || 'articulation')
          } else if (c.name === 'Ornament') {
            const name = ORNAMENTS[value(c, 'subtype')]
            if (!name) {
              lost(value(c, 'subtype') || 'ornament')
              continue
            }
            ornaments.push(el(name))
            for (const sign of children(c, 'Accidental')) {
              const accidental = ACCIDENTALS[value(sign, 'subtype')]
              const placement = value(sign, 'placement') || 'above'
              if (accidental) ornaments.push(leaf('accidental-mark', accidental, { placement }))
            }
          } else if (c.name === 'TremoloSingleChord' || c.name === 'Tremolo') {
            const count = strokes(value(c, 'subtype'))
            if (value(c, 'subtype').startsWith('r'))
              ornaments.push(leaf('tremolo', count, { type: 'single' }))
          } else if (
            !['Note', 'Lyrics', 'Arpeggio', 'TremoloTwoChord', grace, late].includes(c.name) &&
            !LAYOUT.has(c.name)
          )
            lost(c.name)
        }
        if (ornaments.length) own.push(el('ornaments', {}, ...ornaments))
        const drawn = children(node, 'Arpeggio').find((a) => !hidden(a))
        const track = staff * 4 + voice
        // one drawn over several voices is on the first one's chord
        for (let t = 1; t < Number(value(drawn, 'span')); t++)
          rolled.set(`${track + t}:${Math.round(now)}`, drawn!)
        const roll = drawn ?? rolled.get(`${track}:${Math.round(now)}`)
        const arpeggio = value(roll, 'subtype')
        const staffTo = staff + (Number(value(node, 'staffMove')) || 0)
        const small = (n: Xml) => [node, n].some((x) => value(x, 'small') === '1')
        const silent = (n: Xml) => value(n, 'play') === '0'
        const seen = children(node, 'Note').filter((n) => !hidden(n))
        const heard = seen.filter((n) => !(small(n) && silent(n)))
        const cue = seen.length > 0 && !heard.length
        const shown = cue ? seen : heard
        if (shown.length < seen.length) lost('cue note of a chord left out')
        if (node.name === 'Chord' && seen.length < children(node, 'Note').length)
          lost('hidden note')
        // a chord of hidden notes keeps its time
        const rest = !shown.length
        if (rest && (grace || late)) return
        const sound = rest ? [node] : shown
        if (!cue && shown.some(silent)) note('approximated', plan.name, mi, 'silent note plays')
        const notes = sound.map((pitched, i): Xml => {
          const tied = children(pitched, 'Spanner').filter((s) => s.attrs.type === 'Tie')
          const starts = tied.some((s) => child(s, 'next'))
          const stops = tied.some((s) => child(s, 'prev'))
          const marks = i ? [] : own
          const fingers = children(pitched, 'Fingering').map((f) => leaf('fingering', words(f)))
          if (!rest)
            for (const c of pitched.children)
              if (c.name === 'Spanner' && c.attrs.type !== 'Tie') {
                if (child(c, c.attrs.type ?? '')) lost(`${c.attrs.type} line`)
              } else if (!['Spanner', 'Fingering', 'head'].includes(c.name) && !LAYOUT.has(c.name))
                lost(`note ${c.name}`)
          const all = [
            ...(starts ? [el('tied', { type: 'start' })] : []),
            ...(stops ? [el('tied', { type: 'stop' })] : []),
            ...marks,
            ...(fingers.length ? [el('technical', {}, ...fingers)] : []),
            ...(!roll
              ? []
              : arpeggio === '3'
                ? i && i < sound.length - 1
                  ? []
                  : [el('non-arpeggiate', { type: i ? 'top' : 'bottom' })]
                : [el('arpeggiate', arpeggio === '2' ? { direction: 'down' } : {})]),
          ]
          const inner = ratios.at(-1)
          return el(
            'note',
            rest && (hidden(node) || node.name === 'Chord') ? { 'print-object': 'no' } : {},
            !!(grace || late) && el('grace', grace === 'acciaccatura' ? { slash: 'yes' } : {}),
            cue && el('cue'),
            i > 0 && el('chord'),
            rest
              ? el('rest', type === 'measure' ? { measure: 'yes' } : {})
              : pitchXml(pitched, octave?.up),
            !(grace || late) && leaf('duration', ticks),
            starts && el('tie', { type: 'start' }),
            stops && el('tie', { type: 'stop' }),
            plan.drums && !rest && el('instrument', { id: drumId(pitched) }),
            leaf('voice', voiceId),
            type !== 'measure' && leaf('type', type),
            ...Array.from({ length: dots }, () => el('dot')),
            (!!inner || two) &&
              !(grace || late) &&
              el(
                'time-modification',
                {},
                leaf('actual-notes', n * (two ? 2 : 1)),
                leaf('normal-notes', m),
                leaf('normal-type', inner?.type || type),
              ),
            leaf('staff', staffTo >= 0 && staffTo < plan.staves.length ? staffTo + 1 : staff + 1),
            all.length > 0 && el('notations', {}, ...all),
            ...(i || rest ? [] : children(node, 'Lyrics').map(lyric)),
          )
        })
        if (late) {
          // the file has the last of them first
          after.unshift(...notes)
          return
        }
        out.push(...notes)
        if (grace) return
        out.push(...after)
        after = []
        if (notes[0]) lastNote.set(`${staff}:${voice}`, notes[0])
        for (const r of ratios)
          if (!r.begun) {
            r.begun = true
            mark(
              notes[0],
              null,
              el('tuplet', { type: 'start', number: String(ratios.indexOf(r) + 1) }),
            )
          }
        at += ticks
      }

      const pitchXml = (pitched: Xml, up = 0): Xml => {
        const midi = Number(value(pitched, 'pitch')) + up
        const step = (name: string) => {
          const [, letter, sign, octave] = /^([A-G])([#b]*)(-?\d+)$/.exec(name)!
          return {
            letter: letter!,
            alter: sign!.startsWith('b') ? -sign!.length : sign!.length,
            octave: octave!,
          }
        }
        if (plan.drums) {
          const { letter, octave } = step(writtenName(midi, parseKey('C major')!))
          return el('unpitched', {}, leaf('display-step', letter), leaf('display-octave', octave))
        }
        // tonal pitch classes count fifths, 14 = C
        const fifths = Number(value(pitched, 'tpc')) - 13
        const alter = Math.floor(fifths / 7)
        const letter = 'FCGDAEB'[fifths - 7 * alter] ?? 'C'
        const natural = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter]!
        const octave = Math.round((midi - alter - natural) / 12) - 1
        const concert = `${letter}${(alter < 0 ? 'b' : '#').repeat(Math.abs(alter))}${octave}`
        const { letter: name, ...rest } = step(writtenName(midi, key, plan.transpose, [concert]))
        return el(
          'pitch',
          {},
          leaf('step', name),
          rest.alter !== 0 && leaf('alter', rest.alter),
          leaf('octave', rest.octave),
        )
      }
      const drumId = (pitched: Xml) => `${plan.id}-I${Number(value(pitched, 'pitch')) + 1}`
      const lyric = (node: Xml): Xml =>
        el(
          'lyric',
          { number: String((Number(value(node, 'no')) || 0) + 1) },
          leaf('syllabic', value(node, 'syllabic') || 'single'),
          leaf('text', value(node, 'text').replace(GLYPHS, '')),
          (fraction(value(node, 'ticks_f')) > 0 || Number(value(node, 'ticks')) > 0) &&
            el('extend'),
        )

      for (const node of voiceNode.children) {
        const kind = node.name
        if (kind === 'Chord' || kind === 'Rest') chord(node)
        else if (kind === 'location') move(fraction(value(node, 'fractions') || '0'))
        else if (kind === 'Tuplet')
          ratios.push({
            n: Number(value(node, 'actualNotes')) || 1,
            m: Number(value(node, 'normalNotes')) || 1,
            type: value(node, 'baseNote'),
            begun: false,
          })
        else if (kind === 'endTuplet') {
          if (ratios.length)
            mark(last(), null, el('tuplet', { type: 'stop', number: String(ratios.length) }))
          ratios.pop()
        } else if (kind === 'Spanner') spanner(node)
        else if (kind === 'Dynamic') {
          const name = value(node, 'subtype')
          const other = words(node)
          if (hidden(node))
            direction([], { dynamics: String((Number(value(node, 'velocity')) || 80) / 0.9) })
          else {
            // the level and the words beside it, such as "sempre p"
            const [, before, level, rest] =
              /^(?:(.*) )?((?:[pf]{1,6}|m[pf]|r?s?fz?p?|sffz|sfpp|fz)(?=[^\p{L}]|$)) ?(.*)$/u.exec(
                other,
              ) ?? [undefined, other, name === 'other-dynamics' ? '' : name, '']
            if (before) direction([leaf('words', before)])
            if (level) direction([el('dynamics', {}, el(level))])
            if (rest) direction([leaf('words', rest)])
          }
        } else if (kind === 'Tempo') {
          const bpm = Number(value(node, 'tempo')) * 60
          const content = hidden(node) ? '' : tempoWords(node)
          const played = bpm >= 1 && bpm <= 1000 ? { tempo: String(+bpm.toFixed(3)) } : undefined
          direction(content ? [leaf('words', content)] : [], played)
        } else if (kind === 'Fermata') {
          if (!hidden(node)) notations.push(el('fermata'))
        } else if (kind === 'Breath') {
          const caesura = /caesura/i.test(value(node, 'symbol') || value(node, 'subtype'))
          mark(last(), 'articulations', caesura ? el('caesura') : leaf('breath-mark', 'comma'))
        } else if (kind === 'RehearsalMark') direction([leaf('rehearsal', words(node))])
        else if (['StaffText', 'SystemText', 'Expression', 'PlayTechAnnotation'].includes(kind))
          text(node)
        else if (kind === 'Harmony') {
          const symbol = harmony(node)
          if (symbol) out.push(symbol)
          else lost('chord symbol without a root')
        } else if (kind === 'Clef') {
          if (mi || at) out.push(el('attributes', {}, clef(clefName(node), staff)))
        } else if (kind === 'BarLine') {
          const style = BAR_STYLES[value(node, 'subtype')]
          if (style && at < lengths[mi]! - 1) lost('bar line inside a bar')
        } else if (!['KeySig', 'TimeSig', 'Segment'].includes(kind) && !LAYOUT.has(kind)) lost(kind)
      }
      out.push(...after)
      if (notations.length) lost('mark after the last note of a bar')
      move(-at)
      return out
    }

    const clefs = plan.staves.map((staff, s) => {
      const voice = child(bodies[plan.from + s]?.[0], 'voice')
      const header = child(voice, 'Clef')
      return header && !positions(voice!).get(header)
        ? clefName(header)
        : value(staff, 'defaultClef') || (plan.drums ? 'PERC' : 'G')
    })

    first.forEach((head, mi) => {
      const out: Xml[] = []
      const attributes: Xml[] = mi ? [] : [leaf('divisions', DIVISIONS)]
      if (keys.has(mi) || !mi) {
        key = parseKey(`${MAJOR_KEYS[(keys.get(mi) ?? 0) + 7]} major`)!
        written = writtenKey(key, plan.transpose)
        attributes.push(el('key', {}, leaf('fifths', written.alteration)))
      }
      const [beats, type] = meters.get(mi)?.split('/') ?? []
      if (beats && type)
        attributes.push(el('time', {}, leaf('beats', beats), leaf('beat-type', type)))
      if (!mi) {
        attributes.push(leaf('staves', plan.staves.length), ...clefs.map((c, s) => clef(c, s)))
        const octaves = Math.trunc(plan.transpose / 12)
        if (plan.transpose)
          attributes.push(
            el(
              'transpose',
              {},
              leaf('chromatic', plan.transpose % 12),
              octaves !== 0 && leaf('octave-change', octaves),
            ),
          )
      }
      if (attributes.length) out.push(el('attributes', {}, ...attributes))
      plan.staves.forEach((_, s) => {
        const measure = bodies[plan.from + s]?.[mi]
        children(measure, 'voice').forEach((voice, v) => {
          if (v < 4) out.push(...stream(voice, mi, s, v))
        })
      })
      const total = lengths[mi]!
      out.push(el('forward', {}, leaf('duration', total)))
      const upbeat = head.attrs.len !== undefined || !!child(head, 'irregular')
      measures.push(
        el('measure', { number: String(mi + 1), ...(upbeat ? { implicit: 'yes' } : {}) }, ...out),
      )
    })
    return el('part', { id: plan.id }, ...measures)
  })

  // the score's own marks, once
  children(partXml[0], 'measure').forEach((measure, mi) => {
    const head = first[mi]!
    const start: Xml[] = []
    const stop: Xml[] = []
    for (const marker of children(head, 'Marker')) {
      const label = value(marker, 'label')
      if (/segno/i.test(label)) start.push(jumpMark(el('segno'), { segno: 'segno' }))
      else if (/^(codab|varcoda|codetta)$/.test(label))
        start.push(jumpMark(el('coda'), { coda: 'coda' }))
      else if (label === 'fine') stop.push(jumpMark(leaf('words', 'Fine'), { fine: 'yes' }))
      else if (/^(to)?coda/i.test(label))
        stop.push(jumpMark(leaf('words', 'To Coda'), { tocoda: 'coda' }))
      else note('dropped', plans[0]!.name, mi, `marker ${label}`)
    }
    for (const jump of children(head, 'Jump')) {
      const capo = value(jump, 'jumpTo') !== 'segno'
      const until = value(jump, 'playUntil')
      const al = until === 'fine' ? ' al Fine' : value(jump, 'continueAt') ? ' al Coda' : ''
      stop.push(
        jumpMark(
          leaf('words', `${capo ? 'D.C.' : 'D.S.'}${al}`),
          capo ? { dacapo: 'yes' } : { dalsegno: 'segno' },
        ),
      )
    }
    const ending = endings.get(mi)
    const repeat = child(head, 'endRepeat')
    if (child(head, 'startRepeat') || ending?.start)
      start.unshift(
        el(
          'barline',
          { location: 'left' },
          !!ending?.start && el('ending', { number: ending.start, type: 'start' }),
          !!child(head, 'startRepeat') && el('repeat', { direction: 'forward' }),
        ),
      )
    const line = descendants(head, 'BarLine').at(-1)
    const style = BAR_STYLES[value(line, 'subtype')]
    if (repeat || ending?.stop || style)
      stop.push(
        el(
          'barline',
          { location: 'right' },
          !!style && leaf('bar-style', style),
          !!ending?.stop && el('ending', { number: ending.stop, type: 'stop' }),
          !!repeat &&
            el('repeat', { direction: 'backward', times: String(Number(value(repeat)) || 2) }),
        ),
      )
    const at = measure.children.findIndex((c) => c.name !== 'attributes')
    measure.children.splice(at < 0 ? measure.children.length : at, 0, ...start)
    measure.children.push(...stop)
  })

  const tag = (name: string) =>
    value(children(source, 'metaTag').find((t) => t.attrs.name === name))
  const creators = children(source, 'metaTag')
    .filter((t) => CREATORS.has(t.attrs.name ?? '') && value(t))
    .map((t) => leaf('creator', value(t), { type: t.attrs.name! }))
  const frames = descendants(children(source, 'Staff')[0]!, 'Text')
  const title =
    tag('workTitle') || words(frames.find((t) => value(t, 'style').toLowerCase() === 'title'))
  const kept = [title, tag('movementTitle'), ...creators.map((c) => c.text)].join('\n')
  for (const text of frames.map((t) => words(t)))
    if (text && !kept.includes(text))
      note('dropped', plans[0]!.name, 0, `text "${text.slice(0, 80)}"`)
  return {
    report,
    score: el(
      'score-partwise',
      { version: '4.0' },
      !!title && el('work', {}, leaf('work-title', title)),
      !!tag('movementTitle') && leaf('movement-title', tag('movementTitle')),
      el(
        'identification',
        {},
        ...creators,
        !!tag('copyright') && leaf('rights', tag('copyright')),
        !!tag('source') && leaf('source', tag('source')),
      ),
      el('part-list', {}, ...plans.map(partDefinition)),
      ...partXml,
    ),
  }

  function partDefinition(plan: (typeof plans)[number]): Xml {
    const pitches = plan.drums
      ? [
          ...new Set(
            bodies
              .slice(plan.from, plan.from + plan.staves.length)
              .flatMap((m) =>
                m.flatMap((x) => descendants(x, 'Note').map((n) => value(n, 'pitch'))),
              ),
          ),
        ].map(Number)
      : []
    const program = descendants(plan.instrument ?? el('none'), 'program')[0]?.attrs.value
    return el(
      'score-part',
      { id: plan.id },
      leaf('part-name', plan.name),
      ...(plan.drums
        ? pitches.map((p) =>
            el(
              'score-instrument',
              { id: `${plan.id}-I${p + 1}` },
              leaf('instrument-name', drumName(plan.instrument, p)),
            ),
          )
        : [
            el(
              'score-instrument',
              { id: `${plan.id}-I1` },
              leaf('instrument-name', words(plan.instrument, 'trackName') || plan.name),
              !!value(plan.instrument, 'instrumentId') &&
                leaf('instrument-sound', value(plan.instrument, 'instrumentId')),
            ),
          ]),
      ...(plan.drums
        ? pitches.map((p) =>
            el(
              'midi-instrument',
              { id: `${plan.id}-I${p + 1}` },
              leaf('midi-channel', 10),
              leaf('midi-unpitched', p + 1),
            ),
          )
        : program
          ? [
              el(
                'midi-instrument',
                { id: `${plan.id}-I1` },
                leaf('midi-program', Number(program) + 1),
              ),
            ]
          : []),
    )
  }
}
