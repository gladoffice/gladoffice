// SPDX-License-Identifier: Apache-2.0
/**
 * LilyPond event stream (written by `events.ly`) → MusicXML 4.0 partwise
 * (docs/spec/music.md, Interchange › Classical and public-domain imports › LilyPond sources).
 *
 * Every onset and duration is an exact rational from LilyPond's own interpretation of
 * the source; `divisions` is the least common multiple that makes them all integers.
 * One part per LilyPond Staff; voices are numbered per staff by Voice context.
 */

export interface LilyTempo {
  /** position in quarter notes from the start, as [numerator, denominator] */
  at: [number, number]
  /** quarter notes per minute */
  bpm: number
}
export interface LilyOptions {
  /** the tempo map of the LilyPond-rendered MIDI file; preferred for `<sound tempo>` */
  tempos?: LilyTempo[]
  title?: string
  /** which recorded score to convert (0-based); default the first with notes */
  score?: number
}
export interface LilyReport {
  kind: 'dropped' | 'approximated'
  what: string
}

// ---------- exact rationals ----------

type Q = readonly [number, number]
const gcd = (a: number, b: number): number => {
  a = Math.abs(a)
  b = Math.abs(b)
  while (b) [a, b] = [b, a % b]
  return a
}
const lcm = (a: number, b: number): number => (a / gcd(a, b)) * b
const q = (n: number, d = 1): Q => {
  if (d < 0) [n, d] = [-n, -d]
  const g = gcd(n, d) || 1
  return [n / g, d / g]
}
const ZERO = q(0)
const add = (a: Q, b: Q): Q => q(a[0] * b[1] + b[0] * a[1], a[1] * b[1])
const sub = (a: Q, b: Q): Q => q(a[0] * b[1] - b[0] * a[1], a[1] * b[1])
const mul = (a: Q, b: Q): Q => q(a[0] * b[0], a[1] * b[1])
const div = (a: Q, b: Q): Q => q(a[0] * b[1], a[1] * b[0])
const cmp = (a: Q, b: Q): number => Math.sign(a[0] * b[1] - b[0] * a[1])
const eq = (a: Q, b: Q): boolean => a[0] === b[0] && a[1] === b[1]
const max = (a: Q, b: Q): Q => (cmp(a, b) >= 0 ? a : b)
const parseQ = (text: string | undefined): Q => {
  if (!text) return ZERO
  const [n, d] = text.split('/')
  const num = Number(n),
    den = Number(d ?? 1)
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0)
    throw new Error(`LilyPond events: bad rational "${text}"`)
  return q(num, den)
}

// ---------- parsing ----------

interface Ev {
  kind: string
  main: Q
  grace: Q
  staff: string
  voice: string
  f: Record<string, string>
  seq: number
  /** the staff's transposition when the event was recorded ("steps/semitones") */
  trans: string
}
interface StaffInfo {
  name: string
  short: string
  midi: string
  group: string
  groupname: string
  trans: string
  /** the first clef: "glyph/position/transposition" */
  clef: string
}
interface Score {
  contexts: Map<string, { type: string; name: string; parent: string; order: number }>
  staves: Map<string, StaffInfo>
  events: Ev[]
}

function parse(text: string): Score[] {
  const scores: Score[] = []
  let score: Score | undefined
  let seq = 0
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (!line || line.startsWith('#')) continue
    const cells = line.split('\t')
    const kind = cells[0]!
    if (kind === 'score') {
      score = { contexts: new Map(), staves: new Map(), events: [] }
      scores.push(score)
      continue
    }
    if (!score) throw new Error('LilyPond events: a line comes before the first score line')
    if (kind === 'context') {
      const [, id = '', type = '', name = '', parent = ''] = cells
      if (!score.contexts.has(id))
        score.contexts.set(id, { type, name, parent, order: score.contexts.size })
      continue
    }
    const fields = (from: number): Record<string, string> => {
      const f: Record<string, string> = {}
      for (const cell of cells.slice(from)) {
        const at = cell.indexOf('=')
        if (at > 0) f[cell.slice(0, at)] = cell.slice(at + 1)
      }
      return f
    }
    if (kind === 'staff') {
      const f = fields(2)
      score.staves.set(cells[1]!, {
        name: f.name ?? '',
        short: f.short ?? '',
        midi: f.midi ?? '',
        group: f.group ?? '',
        groupname: f.groupname ?? '',
        trans: f.trans ?? '',
        clef: score.staves.get(cells[1]!)?.clef || f.clef || '',
      })
      continue
    }
    const staff = cells[3] ?? ''
    score.events.push({
      kind,
      main: parseQ(cells[1]),
      grace: parseQ(cells[2]),
      staff,
      voice: cells[4] ?? '',
      f: fields(5),
      seq: seq++,
      trans: score.staves.get(staff)?.trans ?? '',
    })
  }
  return scores
}

// ---------- tables ----------

const STEPS = 'CDEFGAB'
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11]
const STEP_FIFTHS = [0, 2, 4, -1, 1, 3, 5]
const TYPES: Record<number, string> = {
  [-3]: 'maxima',
  [-2]: 'long',
  [-1]: 'breve',
  0: 'whole',
  1: 'half',
  2: 'quarter',
  3: 'eighth',
  4: '16th',
  5: '32nd',
  6: '64th',
  7: '128th',
  8: '256th',
  9: '512th',
  10: '1024th',
}
const MODES: Record<number, string> = {
  1: 'lydian',
  0: 'major',
  [-1]: 'mixolydian',
  [-2]: 'dorian',
  [-3]: 'minor',
  [-4]: 'phrygian',
  [-5]: 'locrian',
}
/** General MIDI programs, spelled as LilyPond's midiInstrument names them. */
const GM_NAMES = [
  'acoustic grand',
  'bright acoustic',
  'electric grand',
  'honky-tonk',
  'electric piano 1',
  'electric piano 2',
  'harpsichord',
  'clav',
  'celesta',
  'glockenspiel',
  'music box',
  'vibraphone',
  'marimba',
  'xylophone',
  'tubular bells',
  'dulcimer',
  'drawbar organ',
  'percussive organ',
  'rock organ',
  'church organ',
  'reed organ',
  'accordion',
  'harmonica',
  'concertina',
  'acoustic guitar (nylon)',
  'acoustic guitar (steel)',
  'electric guitar (jazz)',
  'electric guitar (clean)',
  'electric guitar (muted)',
  'overdriven guitar',
  'distorted guitar',
  'guitar harmonics',
  'acoustic bass',
  'electric bass (finger)',
  'electric bass (pick)',
  'fretless bass',
  'slap bass 1',
  'slap bass 2',
  'synth bass 1',
  'synth bass 2',
  'violin',
  'viola',
  'cello',
  'contrabass',
  'tremolo strings',
  'pizzicato strings',
  'orchestral harp',
  'timpani',
  'string ensemble 1',
  'string ensemble 2',
  'synthstrings 1',
  'synthstrings 2',
  'choir aahs',
  'voice oohs',
  'synth voice',
  'orchestra hit',
  'trumpet',
  'trombone',
  'tuba',
  'muted trumpet',
  'french horn',
  'brass section',
  'synthbrass 1',
  'synthbrass 2',
  'soprano sax',
  'alto sax',
  'tenor sax',
  'baritone sax',
  'oboe',
  'english horn',
  'bassoon',
  'clarinet',
  'piccolo',
  'flute',
  'recorder',
  'pan flute',
  'blown bottle',
  'shakuhachi',
  'whistle',
  'ocarina',
  'lead 1 (square)',
  'lead 2 (sawtooth)',
  'lead 3 (calliope)',
  'lead 4 (chiff)',
  'lead 5 (charang)',
  'lead 6 (voice)',
  'lead 7 (fifths)',
  'lead 8 (bass+lead)',
  'pad 1 (new age)',
  'pad 2 (warm)',
  'pad 3 (polysynth)',
  'pad 4 (choir)',
  'pad 5 (bowed)',
  'pad 6 (metallic)',
  'pad 7 (halo)',
  'pad 8 (sweep)',
  'fx 1 (rain)',
  'fx 2 (soundtrack)',
  'fx 3 (crystal)',
  'fx 4 (atmosphere)',
  'fx 5 (brightness)',
  'fx 6 (goblins)',
  'fx 7 (echoes)',
  'fx 8 (sci-fi)',
  'sitar',
  'banjo',
  'shamisen',
  'koto',
  'kalimba',
  'bagpipe',
  'fiddle',
  'shanai',
  'tinkle bell',
  'agogo',
  'steel drums',
  'woodblock',
  'taiko drum',
  'melodic tom',
  'synth drum',
  'reverse cymbal',
  'guitar fret noise',
  'breath noise',
  'seashore',
  'bird tweet',
  'telephone ring',
  'helicopter',
  'applause',
  'gunshot',
]
/** LilyPond articulation types → [MusicXML notations group, element]. */
const MARKS: Record<string, [string, string]> = {
  staccato: ['articulations', 'staccato'],
  staccatissimo: ['articulations', 'staccatissimo'],
  accent: ['articulations', 'accent'],
  marcato: ['articulations', 'strong-accent'],
  tenuto: ['articulations', 'tenuto'],
  portato: ['articulations', 'detached-legato'],
  espressivo: ['articulations', 'soft-accent'],
  stopped: ['technical', 'stopped'],
  open: ['technical', 'open'],
  upbow: ['technical', 'up-bow'],
  downbow: ['technical', 'down-bow'],
  flageolet: ['technical', 'harmonic'],
  snappizzicato: ['technical', 'snap-pizzicato'],
  thumb: ['technical', 'thumb-position'],
  trill: ['ornaments', 'trill-mark'],
  turn: ['ornaments', 'turn'],
  reverseturn: ['ornaments', 'inverted-turn'],
  mordent: ['ornaments', 'mordent'],
  prall: ['ornaments', 'inverted-mordent'],
  fermata: ['fermata', 'normal'],
  shortfermata: ['fermata', 'angled'],
  longfermata: ['fermata', 'square'],
  verylongfermata: ['fermata', 'square'],
  veryshortfermata: ['fermata', 'angled'],
  henzeshortfermata: ['fermata', 'angled'],
  henzelongfermata: ['fermata', 'square'],
}
const DYNAMICS = new Set(
  'p pp ppp pppp ppppp pppppp f ff fff ffff fffff ffffff mp mf sf sfp sfpp fp rf rfz sfz sffz fz n pf sfzp'.split(
    ' ',
  ),
)

const esc = (text: string | number): string =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// ---------- notes and voices ----------

interface Note {
  ev: Ev
  rest: boolean
  /** a whole-measure rest from R */
  measureRest: boolean
  /** "octave/notename/alteration" */
  pitch: string
  /** sounding MIDI key (with the staff's transposition) */
  key: number
  drum: string
  log: number
  dots: number
  scale: Q
  grace: string
  marks: Set<string>
  tieStart: boolean
  tieStop: boolean
  slurs: { type: 'start' | 'stop'; id: string; num?: number }[]
  tuplets: ('start' | 'stop')[]
  wavy: ('start' | 'stop')[]
  arpeggio: boolean
  /** the tuplet's unit when it is shorter than the note's own value (`normal-type`) */
  normalLog?: number
}
/** Notes that sound together in one voice: a chord, a single note, a rest. */
interface Group {
  at: Q
  grace: Q
  dur: Q
  notes: Note[]
  voiceCtx: string
  lane: number
  /** written spelling of a piece split at a bar line: [log, dots] */
  spelled?: [number, number] | null
}

const writtenLength = (log: number, dots: number): Q =>
  mul(log >= 0 ? q(1, 2 ** log) : q(2 ** -log), q(2 ** (dots + 1) - 1, 2 ** dots))

/** Written values (log, dots) that add up to `length` whole notes, at most 6 of them. */
function spell(length: Q): [number, number][] | null {
  const out: [number, number][] = []
  let rest = length
  while (cmp(rest, ZERO) > 0 && out.length < 6) {
    let log = -3
    while (log < 12 && cmp(writtenLength(log, 0), rest) > 0) log++
    if (log >= 12) return null
    let dots = 0
    while (dots < 4 && cmp(writtenLength(log, dots + 1), rest) <= 0) dots++
    out.push([log, dots])
    rest = sub(rest, writtenLength(log, dots))
  }
  return cmp(rest, ZERO) === 0 ? out : null
}

function parseDur(text: string | undefined): { log: number; dots: number; scale: Q; length: Q } {
  const [log = '2', dots = '0', num = '1', den = '1'] = (text ?? '').split('/')
  const scale = q(Number(num), Number(den))
  const l = Number(log),
    d = Number(dots)
  return { log: l, dots: d, scale, length: mul(writtenLength(l, d), scale) }
}

// ---------- the converter ----------

/** The scores an event stream records, with how many notes each has (for picking one). */
export function lilyScores(text: string): { notes: number }[] {
  return parse(text).map((s) => ({ notes: s.events.filter((e) => e.kind === 'note').length }))
}

export function eventsToMusicXml(
  text: string,
  options: LilyOptions = {},
): { xml: string; report: LilyReport[] } {
  const reports = new Map<string, { kind: LilyReport['kind']; count: number }>()
  const report = (kind: LilyReport['kind'], what: string): void => {
    const old = reports.get(what)
    if (old) old.count++
    else reports.set(what, { kind, count: 1 })
  }
  const scores = parse(text)
  const score = scores[options.score ?? defaultScore(scores)]
  if (!score) throw new Error('LilyPond events: no score was recorded')
  // rests without a length are silent placeholders (\partCombine writes them)
  const events = score.events.filter((e) => {
    const lengthless = ['note', 'rest', 'mmrest'].includes(e.kind) && !e.f.dur
    if (lengthless && e.kind === 'note') report('dropped', 'note without a length')
    return !lengthless
  })
  const key = (e: { main: Q; grace: Q }): string =>
    `${e.main[0]}/${e.main[1]}|${e.grace[0]}/${e.grace[1]}`
  const byMoment = (
    a: { main: Q; grace: Q; seq?: number },
    b: { main: Q; grace: Q; seq?: number },
  ): number => cmp(a.main, b.main) || cmp(a.grace, b.grace) || (a.seq ?? 0) - (b.seq ?? 0)

  // ----- staves → parts -----
  const ctxOrder = (id: string): number => score.contexts.get(id)?.order ?? 1e9
  const noteStaves = new Set(
    events.filter((e) => ['note', 'rest', 'mmrest'].includes(e.kind)).map((e) => e.staff),
  )
  const noteStaffList = [...noteStaves].sort((a, b) => ctxOrder(a) - ctxOrder(b))
  if (!noteStaffList.length) throw new Error('LilyPond events: the score has no notes')
  /**
   * A piano's staves make one part: a PianoStaff, or a GrandStaff whose staves have no
   * names of their own and play one instrument; every other staff is its own part
   * (an orchestral GrandStaff groups instruments, e.g. horns in F and in E-flat).
   */
  const keyboard = new Set<string>()
  for (const [id, ctx] of score.contexts) {
    if (ctx.type === 'PianoStaff') keyboard.add(id)
    if (ctx.type !== 'GrandStaff') continue
    const members = noteStaffList.map((m) => score.staves.get(m)).filter((i) => i?.group === id)
    const one = (f: (i: StaffInfo) => string): boolean =>
      new Set(members.map((i) => f(i!))).size <= 1
    if (members.every((i) => !i!.name.trim()) && one((i) => i.trans) && one((i) => i.midi))
      keyboard.add(id)
  }
  const partKey = (staff: string): string => {
    const group = score.staves.get(staff)?.group ?? ''
    return keyboard.has(group) ? group : staff
  }
  const parts: string[] = [...new Set(noteStaffList.map(partKey))]
  const partMembers = new Map(
    parts.map((p) => [p, noteStaffList.filter((s) => partKey(s) === p)] as const),
  )
  /** staves without notes (Dynamics, global voices) give their marks to the staff above */
  const noteStaffOf = (staff: string): string => {
    if (noteStaves.has(staff)) return staff
    const order = ctxOrder(staff)
    const above = noteStaffList.filter((s) => ctxOrder(s) < order)
    return above[above.length - 1] ?? noteStaffList[0]!
  }
  const partOf = (staff: string): string => partKey(noteStaffOf(staff))
  /** the staff number inside its part, 1-based */
  const staffNo = (staff: string): number => {
    const own = noteStaffOf(staff)
    return partMembers.get(partKey(own))!.indexOf(own) + 1
  }

  // ----- bars -----
  let end = ZERO
  for (const e of events) {
    end = max(end, e.main)
    if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'mmrest')
      end = max(end, add(e.main, parseDur(e.f.dur).length))
  }
  interface Bar {
    start: Q
    end: Q
    label: number
    sig: string
    nominal: Q
  }
  const starts: Omit<Bar, 'end'>[] = []
  const timing = events.filter((e) => e.kind === 'timing')
  if (!timing.length) report('approximated', 'no timing recorded; 4/4 assumed')
  const records = timing.length
    ? timing
    : [
        {
          main: ZERO,
          f: { bar: '1', pos: '0', len: '1', sig: '4/4', timing: '1' },
        } as unknown as Ev,
      ]
  records.forEach((r, i) => {
    const pos = parseQ(r.f.pos)
    const len = parseQ(r.f.len || '1')
    const label = Number(r.f.bar ?? 1)
    const sig = r.f.sig ?? ''
    const s = sub(r.main, pos)
    const next = records[i + 1]
    const nextStart = next ? sub(next.main, parseQ(next.f.pos)) : end
    const last = starts[starts.length - 1]
    if (!last && cmp(r.main, s) < 0)
      starts.push({ start: r.main, label: label - 1, sig, nominal: len })
    const ongoing = r.f.timing !== '0' && cmp(len, ZERO) > 0
    for (let k = 0, t = s; k < 100000; k++, t = add(t, len)) {
      if (k > 0 && (!ongoing || cmp(t, nextStart) >= 0)) break
      const prev = starts[starts.length - 1]
      if (!prev || cmp(t, prev.start) > 0)
        starts.push({ start: t, label: label + k, sig, nominal: len })
      else if (eq(t, prev.start)) Object.assign(prev, { sig, nominal: len, label: label + k })
      if (!ongoing) break
    }
  })
  while (starts.length > 1 && cmp(starts[starts.length - 1]!.start, end) >= 0) starts.pop()
  const timed: Bar[] = starts.map((b, i) => ({
    ...b,
    end: starts[i + 1]?.start ?? max(end, add(b.start, ZERO)),
  }))
  const last = timed[timed.length - 1]!
  if (cmp(last.end, last.start) <= 0) last.end = add(last.start, last.nominal)
  // a bar longer than its meter (a cadenza) becomes bars of the meter and a short rest
  const bars: Bar[] = []
  for (const bar of timed) {
    let start = bar.start
    while (cmp(bar.nominal, ZERO) > 0 && cmp(sub(bar.end, start), bar.nominal) > 0) {
      bars.push({ ...bar, start, end: add(start, bar.nominal) })
      start = add(start, bar.nominal)
    }
    if (!eq(start, bar.start)) report('approximated', 'bar longer than its meter split into bars')
    bars.push({ ...bar, start })
  }
  const barAt = (at: Q): number => {
    let lo = 0,
      hi = bars.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (cmp(bars[mid]!.start, at) <= 0) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  // ----- notes -----
  const notes: Note[] = []
  const marksAt = new Map<string, Ev[]>() // voice + moment → voice-level marks
  for (const e of events) {
    if (
      ['tie', 'articulation', 'arpeggio', 'slur', 'phrasingslur', 'tuplet', 'trillspan'].includes(
        e.kind,
      )
    ) {
      const k = `${e.voice}@${key(e)}`
      const list = marksAt.get(k) ?? []
      list.push(e)
      marksAt.set(k, list)
    }
  }
  for (const e of events) {
    if (e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'mmrest') continue
    const d = parseDur(e.f.dur)
    const marks = new Set((e.f.marks ?? '').split(',').filter(Boolean))
    notes.push({
      ev: e,
      rest: e.kind !== 'note',
      measureRest: e.kind === 'mmrest',
      pitch: e.f.pitch ?? '',
      key: Number(e.f.key || 0),
      drum: e.f.drum ?? '',
      log: d.log,
      dots: d.dots,
      scale: d.scale,
      grace: cmp(e.grace, ZERO) !== 0 ? e.f.grace || 'grace' : '',
      marks,
      tieStart: marks.delete('tie'),
      tieStop: false,
      slurs: [],
      tuplets: [],
      wavy: [],
      arpeggio: false,
    })
  }

  // groups: same voice, same moment, same length
  const groups: Group[] = []
  {
    const open = new Map<string, Group>()
    for (const n of notes) {
      const e = n.ev
      const length = n.grace ? ZERO : parseDur(e.f.dur).length
      const k = `${e.staff}|${e.voice}|${key(e)}|${length[0]}/${length[1]}|${n.rest ? 'r' : 'n'}`
      const g = open.get(k)
      if (g && !n.rest) g.notes.push(n)
      else if (g)
        continue // the same rest twice in one voice
      else {
        const group: Group = {
          at: e.main,
          grace: e.grace,
          dur: length,
          notes: [n],
          voiceCtx: e.voice,
          lane: 0,
        }
        open.set(k, group)
        groups.push(group)
      }
    }
  }
  groups.sort((a, b) =>
    byMoment(
      { ...a, main: a.at, seq: a.notes[0]!.ev.seq },
      { ...b, main: b.at, seq: b.notes[0]!.ev.seq },
    ),
  )

  // voice-level marks: ties, articulations, arpeggios, slurs, tuplets, trill spans
  const groupsByVoice = new Map<string, Group[]>()
  for (const g of groups) {
    const list = groupsByVoice.get(g.voiceCtx) ?? []
    list.push(g)
    groupsByVoice.set(g.voiceCtx, list)
  }
  const groupsAt = new Map<string, Group[]>()
  for (const g of groups) {
    const k = `${g.voiceCtx}@${key({ main: g.at, grace: g.grace })}`
    groupsAt.set(k, [...(groupsAt.get(k) ?? []), g])
  }
  /** the voice's chord or note at the event's moment, else its rest there */
  const groupAt = (voice: string, e: Ev): Group | undefined => {
    const list = groupsAt.get(`${voice}@${key(e)}`) ?? []
    return list.find((g) => !g.notes[0]!.rest) ?? list[0]
  }
  /** the voice's last group that starts before the event */
  const groupBefore = (voice: string, e: Ev): Group | undefined => {
    const list = groupsByVoice.get(voice) ?? []
    let lo = 0,
      hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((cmp(list[mid]!.at, e.main) || cmp(list[mid]!.grace, e.grace)) < 0) lo = mid + 1
      else hi = mid
    }
    return list[lo - 1]
  }
  for (const [k, list] of marksAt) {
    const voice = k.slice(0, k.indexOf('@'))
    for (const m of list) {
      const dir = m.f.dir
      if (m.kind === 'tuplet' || m.kind === 'trillspan') {
        const target = dir === 'stop' ? groupBefore(voice, m) : groupAt(voice, m)
        if (!target) continue
        if (m.kind === 'tuplet') target.notes[0]!.tuplets.push(dir === 'stop' ? 'stop' : 'start')
        else {
          if (dir === 'start') target.notes[0]!.marks.add('trill')
          target.notes[0]!.wavy.push(dir === 'stop' ? 'stop' : 'start')
        }
        continue
      }
      const target =
        groupAt(voice, m) ??
        (m.kind === 'slur' || m.kind === 'phrasingslur' ? groupBefore(voice, m) : undefined)
      if (!target) {
        if (m.kind !== 'tie') report('dropped', `${m.kind} without a note`)
        continue
      }
      const pitched = target.notes.filter((n) => !n.rest)
      if (m.kind === 'tie') for (const n of pitched) n.tieStart = true
      else if (m.kind === 'articulation') target.notes[0]!.marks.add(m.f.type ?? '')
      else if (m.kind === 'arpeggio') for (const n of pitched) n.arpeggio = true
      else {
        const id = `${m.kind}:${m.f.id ?? ''}`
        target.notes[0]!.slurs.push({
          type: dir === 'stop' ? 'stop' : 'start',
          id: `${voice}|${id}`,
        })
      }
    }
  }

  // ties end at the next note of the same key in the same voice
  {
    const pending = new Map<string, { n: Note; end: Q }>()
    for (const g of groups) {
      if (g.notes[0]!.rest || cmp(g.grace, ZERO) !== 0) continue
      for (const n of g.notes) {
        const k = `${g.voiceCtx}|${n.key}`
        const p = pending.get(k)
        if (p && eq(p.end, g.at)) n.tieStop = true
        else if (p) report('dropped', 'tie to a note that does not follow')
        pending.delete(k)
        if (n.tieStart) pending.set(k, { n, end: add(g.at, g.dur) })
      }
    }
    for (const p of pending.values()) {
      p.n.tieStart = false
      report('dropped', 'tie without a following note')
    }
  }

  // LilyPond tuplet spans per voice: only notes inside one are tuplet notes
  const tupletSpans = new Map<string, [Q, Q][]>()
  {
    const open = new Map<string, Q[]>()
    for (const e of events) {
      if (e.kind !== 'tuplet') continue
      const stack = open.get(e.voice) ?? []
      open.set(e.voice, stack)
      if (e.f.dir === 'start') stack.push(e.main)
      else {
        const start = stack.pop()
        if (start) tupletSpans.set(e.voice, [...(tupletSpans.get(e.voice) ?? []), [start, e.main]])
      }
    }
  }
  const inTuplet = (g: Group): boolean =>
    (tupletSpans.get(g.voiceCtx) ?? []).some(([a, b]) => cmp(a, g.at) <= 0 && cmp(g.at, b) < 0)

  // split groups at bar lines (notes tie, rests do not; R gives one rest per bar), and
  // write a scaled duration outside a tuplet (c8*7/8) as plain values of its length
  const pieces: Group[] = []
  for (const g of groups) {
    const gEnd = add(g.at, g.dur)
    const first = barAt(g.at)
    const crosses = cmp(g.dur, ZERO) > 0 && cmp(gEnd, bars[first]!.end) > 0
    const measureRest = g.notes[0]!.measureRest
    let scale = g.notes[0]!.scale
    if (!eq(scale, q(1)) && cmp(g.dur, ZERO) > 0 && !measureRest && !inTuplet(g)) {
      const plain = spell(g.dur)
      if (plain) {
        scale = q(1)
        if (plain.length === 1 && !crosses) {
          for (const n of g.notes)
            Object.assign(n, { log: plain[0]![0], dots: plain[0]![1], scale })
          pieces.push(g)
          continue
        }
        if (plain.length > 1) report('approximated', 'scaled duration written as tied plain values')
      } else report('approximated', 'scaled duration kept as a time modification')
    }
    if (!crosses && eq(scale, g.notes[0]!.scale)) {
      pieces.push(g)
      continue
    }
    if (crosses && !measureRest)
      report(
        'approximated',
        g.notes[0]!.rest ? 'rest split at a bar line' : 'note split at a bar line and tied',
      )
    const cuts: Q[] = [g.at]
    for (let b = first; b < bars.length && cmp(bars[b]!.end, gEnd) < 0; b++) cuts.push(bars[b]!.end)
    cuts.push(gEnd)
    const split: Group[] = []
    for (let i = 0; i + 1 < cuts.length; i++) {
      const length = sub(cuts[i + 1]!, cuts[i]!)
      const spelled = measureRest ? [null] : (spell(div(length, scale)) ?? [null])
      if (!spelled[0] && !measureRest) report('approximated', 'note value without a written type')
      let at = cuts[i]!
      for (const s of spelled) {
        const pieceLength = s ? mul(writtenLength(s[0], s[1]), scale) : length
        split.push({
          ...g,
          at,
          dur: pieceLength,
          spelled: s,
          notes: g.notes.map((n) => ({
            ...n,
            scale,
            marks: new Set(n.marks),
            slurs: [...n.slurs],
            tuplets: [...n.tuplets],
            wavy: [...n.wavy],
          })),
        })
        at = add(at, pieceLength)
      }
    }
    split.forEach((p, i) => {
      for (const n of p.notes) {
        if (i > 0) {
          n.marks.clear()
          n.slurs = []
          n.tuplets = []
          n.wavy = []
          n.arpeggio = false
          if (!n.rest) n.tieStop = true
        }
        if (i < split.length - 1 && !n.rest) n.tieStart = true
      }
    })
    pieces.push(...split)
  }

  // ----- lanes per part (a lane is a LilyPond voice, or its overlapping notes) -----
  const partPieces = new Map<string, Group[]>()
  for (const g of pieces) {
    const part = partKey(g.notes[0]!.ev.staff)
    const list = partPieces.get(part) ?? []
    list.push(g)
    partPieces.set(part, list)
  }
  for (const list of partPieces.values()) {
    list.sort((a, b) =>
      byMoment(
        { main: a.at, grace: a.grace, seq: a.notes[0]!.ev.seq },
        { main: b.at, grace: b.grace, seq: b.notes[0]!.ev.seq },
      ),
    )
    const lanes = new Map<string, Q[]>() // voice ctx → end of each lane
    for (const g of list) {
      const ends = lanes.get(g.voiceCtx) ?? []
      lanes.set(g.voiceCtx, ends)
      let lane = ends.findIndex((e) => cmp(e, g.at) <= 0)
      if (lane < 0) {
        lane = ends.length
        ends.push(ZERO)
        if (lane > 0)
          report('approximated', 'overlapping notes in one LilyPond voice written as another voice')
      }
      ends[lane] = max(ends[lane]!, add(g.at, g.dur))
      g.lane = lane
    }
  }
  const laneId = (g: Group): string => `${g.voiceCtx}#${g.lane}`

  // a LilyPond tuplet longer than one bracket (\tuplet 3/2 8 { … }, or a
  // tupletSpannerDuration) is written as one bracket per `normal-notes` of its value
  for (const list of partPieces.values()) {
    for (const [voice, spans] of tupletSpans)
      for (const [a, b] of spans) {
        const inside = list.filter(
          (g) =>
            g.voiceCtx === voice &&
            cmp(g.grace, ZERO) === 0 &&
            cmp(a, g.at) <= 0 &&
            cmp(g.at, b) < 0,
        )
        const first = inside[0]?.notes[0]
        if (!first || eq(first.scale, q(1))) continue
        const chunk = mul(writtenLength(first.log, 0), q(first.scale[0]))
        const count = div(sub(b, a), chunk)
        if (count[1] !== 1 || count[0] < 2) continue
        const chunks: Group[][] = Array.from({ length: count[0] }, () => [])
        let fits = true
        for (const g of inside) {
          const k = Math.floor(div(sub(g.at, a), chunk)[0] / div(sub(g.at, a), chunk)[1])
          const chunkEnd = add(a, mul(chunk, q(k + 1)))
          if (cmp(add(g.at, g.dur), chunkEnd) > 0) fits = false
          chunks[k]?.push(g)
        }
        if (!fits) continue
        for (const g of inside) for (const n of g.notes) n.tuplets = []
        chunks.forEach((c, k) => {
          if (!c.length) return
          const chunkEnd = add(a, mul(chunk, q(k + 1)))
          c[0]!.notes[0]!.tuplets.push('start')
          const lastGroup = c[c.length - 1]!
          if (eq(add(lastGroup.at, lastGroup.dur), chunkEnd))
            lastGroup.notes[0]!.tuplets.push('stop')
          else c[0]!.notes[0]!.tuplets.pop()
        })
      }
  }

  // brackets for scaled notes outside LilyPond tuplets (c8*2/3 d e): a run of one ratio
  // closes after `normal-notes` of a unit, the first note's value or a shorter one
  // (written as `normal-type`), as a written tuplet would
  for (const list of partPieces.values()) {
    const byLane = new Map<string, Group[]>()
    for (const g of list)
      if (cmp(g.grace, ZERO) === 0) byLane.set(laneId(g), [...(byLane.get(laneId(g)) ?? []), g])
    for (const lane of byLane.values()) {
      const free = (g: Group): boolean => {
        const n = g.notes[0]!
        return !eq(n.scale, q(1)) && !inTuplet(g) && !g.spelled && !n.measureRest
      }
      for (let i = 0; i < lane.length; i++) {
        const g = lane[i]!
        if (!free(g)) continue
        const n = g.notes[0]!
        for (let shorter = 0; shorter < 4; shorter++) {
          const unitLog = n.log + shorter
          const end = add(g.at, mul(writtenLength(unitLog, 0), q(n.scale[0])))
          if (barAt(g.at) !== barAt(sub(end, q(1, 1 << 20)))) break
          let j = i
          let closed = false
          for (; j < lane.length; j++) {
            const c = lane[j]!
            if (cmp(c.at, end) >= 0 || !free(c) || !eq(c.notes[0]!.scale, n.scale)) break
            const cEnd = add(c.at, c.dur)
            if (cmp(cEnd, end) > 0) break
            if (eq(cEnd, end)) {
              closed = true
              break
            }
          }
          if (!closed) continue
          if (j > i) {
            n.tuplets.push('start')
            lane[j]!.notes[0]!.tuplets.push('stop')
          }
          if (shorter)
            for (const c of lane.slice(i, j + 1)) for (const m of c.notes) m.normalLog = unitLog
          i = j
          break
        }
      }
    }
  }
  // ----- slur numbers per part -----
  for (const [, list] of partPieces) {
    const used = new Map<string, number>()
    const free = (): number => {
      for (let i = 1; ; i++) if (![...used.values()].includes(i)) return i
    }
    for (const g of list)
      for (const n of g.notes)
        for (const s of n.slurs) {
          if (s.type === 'start') {
            const k = s.id
            if (used.has(k)) report('approximated', 'nested slur of the same kind')
            const num = free()
            used.set(k, num)
            s.num = num
          } else {
            const num = used.get(s.id)
            if (num === undefined) {
              s.num = 0
              report('dropped', 'slur end without a start')
            } else {
              s.num = num
              used.delete(s.id)
            }
          }
        }
  }

  // ----- directions per part -----
  interface Direction {
    at: Q
    seq: number
    xml: string
    staff?: number
  }
  const directions = new Map<string, Direction[]>()
  const attributesAt = new Map<string, { at: Q; seq: number; xml: string }[]>()
  const addDirection = (staff: string, at: Q, seq: number, xml: string): void => {
    const part = partOf(staff)
    const list = directions.get(part) ?? []
    list.push({ at, seq, xml, staff: staffNo(staff) })
    directions.set(part, list)
  }
  const direction = (types: string, placement = '', sound = ''): string =>
    `<direction${placement ? ` placement="${placement}"` : ''}>${types}${sound}</direction>`
  const wedgeOpen = new Map<string, number>()
  const pedalOpen = new Map<string, Ev>()
  let wedgeNumber = 0
  const flushPedal = (staff: string): void => {
    const p = pedalOpen.get(staff)
    if (!p) return
    pedalOpen.delete(staff)
    addDirection(
      staff,
      p.main,
      p.seq,
      direction(
        `<direction-type><pedal type="${p.f.dir === 'start' ? 'start' : 'stop'}" line="yes"/></direction-type>`,
        'below',
      ),
    )
  }
  const keys = new Map<string, string>()
  for (const e of events) {
    switch (e.kind) {
      case 'dynamic': {
        const open = wedgeOpen.get(e.voice)
        if (open !== undefined) {
          addDirection(
            e.staff,
            e.main,
            e.seq - 0.5,
            direction(
              `<direction-type><wedge type="stop" number="${open}"/></direction-type>`,
              'below',
            ),
          )
          wedgeOpen.delete(e.voice)
        }
        const t = (e.f.text ?? '').trim()
        if (!t) {
          report('dropped', 'dynamic without text')
          break
        }
        const inner = DYNAMICS.has(t) ? `<${t}/>` : `<other-dynamics>${esc(t)}</other-dynamics>`
        addDirection(
          e.staff,
          e.main,
          e.seq,
          direction(`<direction-type><dynamics>${inner}</dynamics></direction-type>`, 'below'),
        )
        break
      }
      case 'cresc':
      case 'decresc': {
        const textual = e.f.type === 'text'
        const open = wedgeOpen.get(e.voice)
        if (e.f.dir === 'start') {
          if (open !== undefined)
            addDirection(
              e.staff,
              e.main,
              e.seq - 0.5,
              direction(
                `<direction-type><wedge type="stop" number="${open}"/></direction-type>`,
                'below',
              ),
            )
          wedgeOpen.delete(e.voice)
          if (textual) {
            const words = e.f.text || (e.kind === 'cresc' ? 'cresc.' : 'decresc.')
            addDirection(
              e.staff,
              e.main,
              e.seq,
              direction(`<direction-type><words>${esc(words)}</words></direction-type>`, 'below'),
            )
          } else {
            wedgeNumber = (wedgeNumber % 6) + 1
            wedgeOpen.set(e.voice, wedgeNumber)
            addDirection(
              e.staff,
              e.main,
              e.seq,
              direction(
                `<direction-type><wedge type="${e.kind === 'cresc' ? 'crescendo' : 'diminuendo'}" number="${wedgeNumber}"/></direction-type>`,
                'below',
              ),
            )
          }
        } else if (open !== undefined) {
          addDirection(
            e.staff,
            e.main,
            e.seq,
            direction(
              `<direction-type><wedge type="stop" number="${open}"/></direction-type>`,
              'below',
            ),
          )
          wedgeOpen.delete(e.voice)
        }
        break
      }
      case 'sustain': {
        const p = pedalOpen.get(e.staff)
        if (p && eq(p.main, e.main) && p.f.dir === 'stop' && e.f.dir === 'start') {
          pedalOpen.delete(e.staff)
          addDirection(
            e.staff,
            e.main,
            e.seq,
            direction(
              '<direction-type><pedal type="change" line="yes"/></direction-type>',
              'below',
            ),
          )
        } else {
          flushPedal(e.staff)
          pedalOpen.set(e.staff, e)
        }
        break
      }
      case 'sostenuto':
        if (e.f.dir === 'start')
          addDirection(
            e.staff,
            e.main,
            e.seq,
            direction('<direction-type><pedal type="sostenuto"/></direction-type>', 'below'),
          )
        else report('dropped', 'sostenuto pedal release')
        break
      case 'unacorda':
        report('dropped', 'una corda pedal')
        break
      case 'text': {
        const t = (e.f.text ?? '').trim()
        if (t)
          addDirection(
            e.staff,
            e.main,
            e.seq,
            direction(
              `<direction-type><words>${esc(t)}</words></direction-type>`,
              e.f.place || 'above',
            ),
          )
        break
      }
      case 'key': {
        if (!e.f.tonic) break
        const [, notename, alteration] = splitPitch(e.f.tonic)
        let sharps = 0,
          odd = false
        for (const item of (e.f.alts ?? '').split(',').filter(Boolean)) {
          const alt = parseQ(item.split(':')[1])
          if (eq(alt, q(1, 2))) sharps++
          else if (eq(alt, q(-1, 2))) sharps--
          else if (!eq(alt, ZERO)) odd = true
        }
        if (odd)
          report('approximated', 'key signature with alterations other than one sharp or flat')
        const tonicFifths =
          STEP_FIFTHS[Number(notename)]! + Math.round(Number(eval_(alteration)) * 2) * 7
        const mode = MODES[sharps - tonicFifths] ?? 'none'
        const xml = `<key><fifths>${sharps}</fifths><mode>${mode}</mode></key>`
        const part = partOf(e.staff)
        const k = `${part}|${e.main[0]}/${e.main[1]}`
        if (keys.get(k) === xml) break
        keys.set(k, xml)
        const list = attributesAt.get(part) ?? []
        list.push({ at: e.main, seq: e.seq, xml })
        attributesAt.set(part, list)
        break
      }
      case 'glissando':
      case 'tremolo':
        report('dropped', e.kind)
        break
    }
  }
  for (const staff of [...pedalOpen.keys()]) flushPedal(staff)

  // tempo: the MIDI tempo map when given, else LilyPond's own; marks from \tempo
  const tempoMap: { at: Q; bpm: number }[] = options.tempos
    ? options.tempos.map((t) => ({ at: q(t.at[0], 4 * t.at[1]), bpm: t.bpm }))
    : events
        .filter((e) => e.kind === 'tempo')
        .map((e) => ({ at: e.main, bpm: Number(eval_(e.f.wpm ?? '15')) * 4 }))
  const bpmAt = (at: Q): number | undefined => {
    let bpm: number | undefined
    for (const t of tempoMap) if (cmp(t.at, at) <= 0) bpm = t.bpm
    return bpm
  }
  const soundTempo = (bpm: number | undefined): string =>
    bpm === undefined ? '' : `<sound tempo="${Math.round(bpm * 10000) / 10000}"/>`
  {
    const firstPart = noteStaffList[0]!
    const marks = new Map<string, Ev>()
    for (const e of events)
      if (e.kind === 'tempomark') {
        const k = `${key(e)}|${e.f.text}|${e.f.count}|${e.f.dur}`
        if (!marks.has(k)) marks.set(k, e)
      }
    const marked = new Set<string>()
    for (const e of marks.values()) {
      const parts: string[] = []
      const t = (e.f.text ?? '').trim()
      if (t)
        parts.push(`<direction-type><words font-weight="bold">${esc(t)}</words></direction-type>`)
      if (e.f.count && e.f.dur && e.f.dur !== 'dur=') {
        const d = parseDur(e.f.dur)
        const unit = TYPES[d.log]
        if (unit)
          parts.push(
            `<direction-type><metronome><beat-unit>${unit}</beat-unit>${'<beat-unit-dot/>'.repeat(d.dots)}<per-minute>${esc(e.f.count)}</per-minute></metronome></direction-type>`,
          )
      }
      if (!parts.length) continue
      marked.add(`${e.main[0]}/${e.main[1]}`)
      addDirection(
        firstPart,
        e.main,
        e.seq,
        direction(parts.join(''), 'above', soundTempo(bpmAt(e.main))),
      )
    }
    let previous: number | undefined
    for (const t of tempoMap) {
      if (t.bpm === previous) continue
      previous = t.bpm
      if (marked.has(`${t.at[0]}/${t.at[1]}`)) continue
      addDirection(firstPart, t.at, -1, `<sound tempo="${Math.round(t.bpm * 10000) / 10000}"/>`)
    }
  }

  // ----- divisions -----
  let den = 1
  const need = (x: Q): void => {
    den = lcm(den, mul(x, q(4))[1])
  }
  for (const b of bars) {
    need(b.start)
    need(b.end)
  }
  for (const g of pieces) {
    need(g.at)
    need(g.dur)
  }
  for (const list of directions.values()) for (const d of list) need(d.at)
  for (const list of attributesAt.values()) for (const d of list) need(d.at)
  if (den > 1e9)
    throw new Error('LilyPond events: the rhythms need more than 10^9 divisions per quarter')
  const ticks = (x: Q): number => {
    const v = mul(x, q(4 * den))
    if (v[1] !== 1)
      throw new Error('LilyPond events: a position is not a whole number of divisions')
    return v[0]
  }

  // ----- write -----
  const out: string[] = []
  out.push('<?xml version="1.0" encoding="UTF-8"?>')
  out.push(
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
  )
  out.push('<score-partwise version="4.0">')
  if (options.title) out.push(`<work><work-title>${esc(options.title)}</work-title></work>`)
  out.push(
    '<identification><encoding><software>GladOffice LilyPond events</software></encoding></identification>',
  )
  out.push('<part-list>')
  const partIds = new Map<string, string>()
  const drumIds = new Map<string, Map<number, string>>()
  const groupCounts = new Map<string, number>()
  parts.forEach((part, i) => {
    const id = `P${i + 1}`
    partIds.set(part, id)
    const members = partMembers.get(part)!
    const staff = members[0]!
    const info = score.staves.get(staff)
    let name = members.length > 1 ? (info?.groupname.trim() ?? '') : (info?.name.trim() ?? '')
    if (members.length > 1 && !name)
      name = members.map((m) => score.staves.get(m)?.name.trim()).find(Boolean) ?? 'Piano'
    if (!name && info?.groupname.trim()) {
      const n = (groupCounts.get(info.group) ?? 0) + 1
      groupCounts.set(info.group, n)
      name = `${info.groupname.trim()} ${n}`
    }
    if (!name) name = score.contexts.get(staff)?.type === 'DrumStaff' ? 'Drums' : `Staff ${i + 1}`
    out.push(`<score-part id="${id}"><part-name>${esc(name)}</part-name>`)
    const drums = new Map<number, string>()
    for (const g of partPieces.get(part) ?? [])
      for (const n of g.notes) if (n.drum && !drums.has(n.key)) drums.set(n.key, n.drum)
    if (drums.size) {
      const ids = new Map<number, string>()
      for (const [k, drum] of [...drums].sort((a, b) => a[0] - b[0])) {
        ids.set(k, `${id}-I${k}`)
        out.push(
          `<score-instrument id="${id}-I${k}"><instrument-name>${esc(drum)}</instrument-name></score-instrument>`,
        )
      }
      for (const k of ids.keys())
        out.push(
          `<midi-instrument id="${id}-I${k}"><midi-channel>10</midi-channel><midi-unpitched>${k + 1}</midi-unpitched></midi-instrument>`,
        )
      drumIds.set(part, ids)
    } else {
      const program = GM_NAMES.indexOf((info?.midi ?? '').trim().toLowerCase())
      if (program >= 0)
        out.push(
          `<score-instrument id="${id}-I1"><instrument-name>${esc(info!.midi.trim())}</instrument-name></score-instrument><midi-instrument id="${id}-I1"><midi-program>${program + 1}</midi-program></midi-instrument>`,
        )
      else if (info?.midi.trim()) report('dropped', `MIDI instrument "${info.midi.trim()}"`)
    }
    out.push('</score-part>')
  })
  out.push('</part-list>')

  const durationXml = (x: Q): string => `<duration>${ticks(x)}</duration>`
  const sigXml = (sig: string): string => {
    const [beats, type] = sig.split('/')
    return beats && type
      ? `<time><beats>${esc(beats)}</beats><beat-type>${esc(type)}</beat-type></time>`
      : ''
  }
  const clefXml = (clef: string, number: number, multi: boolean): string => {
    const [glyph = '', position = '', octave = '0'] = clef.split('/')
    const n = multi ? ` number="${number}"` : ''
    const change = Math.round(Number(octave) / 7)
    const octaveXml = change ? `<clef-octave-change>${change}</clef-octave-change>` : ''
    if (glyph.includes('percussion')) return `<clef${n}><sign>percussion</sign></clef>`
    const sign = /clefs\.(G|F|C)/.exec(glyph)?.[1]
    if (sign)
      return `<clef${n}><sign>${sign}</sign><line>${3 + Number(position) / 2}</line>${octaveXml}</clef>`
    // no \clef recorded: LilyPond's default, the treble clef
    return `<clef${n}><sign>G</sign><line>2</line></clef>`
  }
  const transXml = (trans: string): string => {
    if (!trans) return ''
    const [steps = 0, semis = 0] = trans.split('/').map(Number)
    if (!steps && !semis) return ''
    const oct = Math.trunc(steps / 7)
    return `<transpose><diatonic>${steps - 7 * oct}</diatonic><chromatic>${semis - 12 * oct}</chromatic>${oct ? `<octave-change>${oct}</octave-change>` : ''}</transpose>`
  }

  const noteXml = (
    g: Group,
    n: Note,
    chord: boolean,
    voice: number,
    part: string,
    multi: boolean,
  ): string => {
    const x: string[] = ['<note>']
    if (n.grace)
      x.push(
        n.grace === 'acciaccatura' || n.grace === 'slashed' ? '<grace slash="yes"/>' : '<grace/>',
      )
    if (chord) x.push('<chord/>')
    if (n.rest) x.push(n.measureRest && !g.spelled ? '<rest measure="yes"/>' : '<rest/>')
    else if (n.drum) x.push('<unpitched/>')
    else {
      const [octave = '0', notename = '0', alt = '0/1'] = splitPitch(n.pitch)
      const step = Number(notename)
      const alter = Number(eval_(alt)) * 2
      x.push(
        `<pitch><step>${STEPS[step]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${Number(octave) + 4}</octave></pitch>`,
      )
      const written = (Number(octave) + 5) * 12 + STEP_SEMITONES[step]! + alter
      const transSemis = Number((n.ev.trans || '0/0').split('/')[1] ?? 0)
      if (Math.round(written + transSemis) !== n.key)
        report('approximated', 'MIDI key differs from the written pitch')
    }
    if (!n.grace) x.push(durationXml(g.dur))
    if (n.tieStop) x.push('<tie type="stop"/>')
    if (n.tieStart) x.push('<tie type="start"/>')
    if (n.drum) {
      const id = drumIds.get(part)?.get(n.key)
      if (id) x.push(`<instrument id="${id}"/>`)
    }
    x.push(`<voice>${voice}</voice>`)
    const log = g.spelled ? g.spelled[0] : g.spelled === null ? undefined : n.log
    const dots = g.spelled ? g.spelled[1] : n.dots
    if (log !== undefined && TYPES[log] && !(n.measureRest && !g.spelled)) {
      x.push(`<type>${TYPES[log]}</type>`)
      for (let i = 0; i < dots; i++) x.push('<dot/>')
    }
    if (!eq(n.scale, q(1)) && !(n.measureRest && !g.spelled))
      x.push(
        `<time-modification><actual-notes>${n.scale[1]}</actual-notes><normal-notes>${n.scale[0]}</normal-notes>${n.normalLog !== undefined && TYPES[n.normalLog] ? `<normal-type>${TYPES[n.normalLog]}</normal-type>` : ''}</time-modification>`,
      )
    if (multi) x.push(`<staff>${staffNo(n.ev.staff)}</staff>`)
    const notations: string[] = []
    if (n.tieStop) notations.push('<tied type="stop"/>')
    if (n.tieStart) notations.push('<tied type="start"/>')
    for (const s of n.slurs) {
      if (s.num) notations.push(`<slur type="${s.type}" number="${s.num}"/>`)
    }
    for (const t of n.tuplets) notations.push(`<tuplet type="${t}" bracket="yes"/>`)
    const groupsXml: Record<string, string[]> = { articulations: [], technical: [], ornaments: [] }
    for (const m of n.marks) {
      const [name, arg] = m.split(':')
      if ((name === 'fingering' || name === 'string') && arg) {
        groupsXml.technical!.push(`<${name}>${esc(arg)}</${name}>`)
        continue
      }
      const mapped = MARKS[m]
      if (!mapped) {
        report('dropped', `articulation ${m}`)
        continue
      }
      if (mapped[0] === 'fermata') notations.push(`<fermata type="upright">${mapped[1]}</fermata>`)
      else groupsXml[mapped[0]]!.push(`<${mapped[1]}/>`)
    }
    for (const w of n.wavy) groupsXml.ornaments!.push(`<wavy-line type="${w}"/>`)
    for (const [name, list] of Object.entries(groupsXml))
      if (list.length) notations.push(`<${name}>${list.join('')}</${name}>`)
    if (n.arpeggio) notations.push('<arpeggiate/>')
    if (notations.length) x.push(`<notations>${notations.join('')}</notations>`)
    x.push('</note>')
    return x.join('')
  }

  /**
   * Time a voice skips (LilyPond spacers): a forward, or hidden rests in the rhythm of the
   * neighbouring note when the gap is a tuplet value, so the voice's tuplet stays whole.
   */
  const gapXml = (
    from: Q,
    to: Q,
    voice: number,
    near: Group,
    multi: boolean,
    barStart: Q,
  ): string => {
    const staff = multi ? `<staff>${staffNo(near.notes[0]!.ev.staff)}</staff>` : ''
    const forward = (length: Q): string =>
      `<forward>${durationXml(length)}<voice>${voice}</voice>${staff}</forward>`
    const gap = sub(to, from)
    const n = near.notes[0]!
    const scale = n.scale
    if (spell(gap) || eq(scale, q(1))) return forward(gap)
    // hidden rests of the neighbouring note's own value up to the end of its tuplet unit
    // (counted from the bar start), so the group stays whole; a forward for the rest
    const unit = writtenLength(n.log, 0)
    const chunk = mul(unit, q(scale[0]))
    const index = div(sub(from, barStart), chunk)
    let fillTo = add(barStart, mul(chunk, q(Math.ceil(index[0] / index[1]))))
    if (cmp(fillTo, from) <= 0 || cmp(fillTo, to) > 0) fillTo = to
    const count = div(div(sub(fillTo, from), scale), unit)
    const values: [number, number][] | null =
      count[1] === 1 && count[0] <= 32
        ? Array.from({ length: count[0] }, (): [number, number] => [n.log, 0])
        : spell(div(sub(fillTo, from), scale))
    if (!values) return forward(gap)
    const lengths = values.map(([log, dots]) => mul(writtenLength(log, dots), scale))
    if (lengths.some((l) => mul(l, q(4 * den))[1] !== 1)) return forward(gap)
    const hidden = values
      .map(
        ([log, dots], i) =>
          `<note print-object="no"><rest/>${durationXml(lengths[i]!)}<voice>${voice}</voice><type>${TYPES[log]}</type>${'<dot/>'.repeat(dots)}<time-modification><actual-notes>${scale[1]}</actual-notes><normal-notes>${scale[0]}</normal-notes></time-modification>${staff}</note>`,
      )
      .join('')
    return hidden + (cmp(fillTo, to) < 0 ? forward(sub(to, fillTo)) : '')
  }

  for (const part of parts) {
    out.push(`<part id="${partIds.get(part)}">`)
    const members = partMembers.get(part)!
    const multi = members.length > 1
    const list = partPieces.get(part) ?? []
    /** voice numbers stay with a lane while it plays in consecutive bars */
    let numbers = new Map<string, number>()
    const dirs = (directions.get(part) ?? []).sort((a, b) => cmp(a.at, b.at) || a.seq - b.seq)
    const attrs = (attributesAt.get(part) ?? []).sort((a, b) => cmp(a.at, b.at) || a.seq - b.seq)
    const firstTrans = list.find((g) => !g.notes[0]!.rest)?.notes[0]!.ev.trans ?? ''
    let trans = firstTrans
    let sig = ''
    let gi = 0,
      di = 0,
      ai = 0
    bars.forEach((bar, bi) => {
      // a short bar (a pickup, or a bar LilyPond's timing cuts short) is implicit
      const implicit = cmp(sub(bar.end, bar.start), bar.nominal) < 0
      const number = implicit && bi === 0 ? 0 : bar.label
      out.push(`<measure number="${number}"${implicit ? ' implicit="yes"' : ''}>`)
      const head: string[] = []
      if (bi === 0) head.push(`<divisions>${den}</divisions>`)
      const startKeys: string[] = []
      while (ai < attrs.length && cmp(attrs[ai]!.at, bar.start) <= 0)
        startKeys.splice(0, startKeys.length, attrs[ai++]!.xml)
      head.push(...startKeys)
      if (bar.sig !== sig) {
        head.push(sigXml(bar.sig))
        sig = bar.sig
      }
      const barGroups: Group[] = []
      while (gi < list.length && (bi === bars.length - 1 || cmp(list[gi]!.at, bar.end) < 0))
        barGroups.push(list[gi++]!)
      const newTrans = barGroups.find((g) => !g.notes[0]!.rest)?.notes[0]!.ev.trans
      if (bi === 0) {
        if (multi) head.push(`<staves>${members.length}</staves>`)
        members.forEach((m, i) => head.push(clefXml(score.staves.get(m)?.clef ?? '', i + 1, multi)))
        head.push(transXml(firstTrans))
      } else if (newTrans !== undefined && newTrans !== trans) {
        head.push(
          transXml(newTrans) ||
            '<transpose><diatonic>0</diatonic><chromatic>0</chromatic></transpose>',
        )
        trans = newTrans
      }
      if (head.some(Boolean)) out.push(`<attributes>${head.join('')}</attributes>`)

      // directions and mid-bar key changes at their exact positions
      let cursor = bar.start
      const moveTo = (at: Q): void => {
        const d = sub(at, cursor)
        if (cmp(d, ZERO) > 0) out.push(`<forward>${durationXml(d)}</forward>`)
        else if (cmp(d, ZERO) < 0) out.push(`<backup>${durationXml(sub(cursor, at))}</backup>`)
        cursor = at
      }
      const inBar = (at: Q): boolean => bi === bars.length - 1 || cmp(at, bar.end) < 0
      const marks: { at: Q; seq: number; xml: string }[] = []
      while (di < dirs.length && inBar(dirs[di]!.at)) marks.push(dirs[di++]!)
      while (ai < attrs.length && inBar(attrs[ai]!.at)) {
        const a = attrs[ai++]!
        marks.push({ ...a, xml: `<attributes>${a.xml}</attributes>` })
      }
      marks.sort((a, b) => cmp(a.at, b.at) || a.seq - b.seq)
      for (const m of marks) {
        moveTo(max(m.at, bar.start))
        const staff = 'staff' in m && multi ? `<staff>${m.staff}</staff>` : ''
        out.push(
          staff
            ? m.xml.replace(/(<sound [^>]*\/>)?<\/direction>$/, `${staff}$1</direction>`)
            : m.xml,
        )
      }
      // voices: a lane keeps its number from the previous bar, others take the lowest free
      const ids = [...new Set(barGroups.map(laneId))]
      const held = new Map(ids.filter((id) => numbers.has(id)).map((id) => [id, numbers.get(id)!]))
      for (const id of ids) {
        if (held.has(id)) continue
        let v = 1
        while ([...held.values()].includes(v)) v++
        held.set(id, v)
      }
      numbers = held
      if (held.size > 4) report('approximated', 'more than four voices in a bar')
      const lanes = [...new Set(held.values())].sort((a, b) => a - b)
      for (const voice of lanes) {
        moveTo(bar.start)
        let last: Group | undefined
        for (const g of barGroups) {
          if (held.get(laneId(g)) !== voice) continue
          if (cmp(g.at, cursor) > 0) {
            out.push(gapXml(cursor, g.at, voice, last ?? g, multi, bar.start))
            cursor = g.at
          }
          g.notes.forEach((n, i) => out.push(noteXml(g, n, i > 0, voice, part, multi)))
          cursor = add(g.at, g.dur)
          last = g
        }
        // a voice that stops inside a tuplet rhythm (spacers) completes it with hidden rests
        if (last && cmp(cursor, bar.end) < 0 && !spell(sub(bar.end, cursor))) {
          out.push(gapXml(cursor, bar.end, voice, last, multi, bar.start))
          cursor = bar.end
        }
      }
      // a bar whose voices stop early (spacer rests) still lasts to its end
      if (cmp(cursor, bar.end) < 0 && bi < bars.length - 1) moveTo(bar.end)
      else if (!lanes.length) moveTo(bar.end)
      out.push('</measure>')
    })
    out.push('</part>')
  }
  out.push('</score-partwise>')
  const reportList: LilyReport[] = [...reports].map(([what, r]) => ({
    kind: r.kind,
    what: r.count > 1 ? `${what} (${r.count} times)` : what,
  }))
  return { xml: out.join('\n') + '\n', report: reportList }
}

/** The first score with notes, else the first. */
function defaultScore(scores: Score[]): number {
  return Math.max(
    0,
    scores.findIndex((s) => s.events.some((e) => e.kind === 'note')),
  )
}
/** "octave/notename/num/den" → [octave, notename, "num/den"] */
function splitPitch(pitch: string): [string, string, string] {
  const [octave = '0', notename = '0', num = '0', den = '1'] = pitch.split('/')
  return [octave, notename, `${num}/${den}`]
}
function eval_(rational: string): number {
  const [n, d] = rational.split('/')
  return Number(n) / Number(d ?? 1)
}
