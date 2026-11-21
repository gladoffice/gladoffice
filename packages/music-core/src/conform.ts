// SPDX-License-Identifier: Apache-2.0
/**
 * Film timing (docs/spec/music/cli-and-acceptance.md, Film timing): a bar plan from a
 * film's anchors, so hits land on downbeats and accents on group starts, and the score's
 * own bar times. Pure: no DOM, no Node APIs.
 */
import { arrange, secondsAt } from './arrange'
import { BPM_RANGE, type MusicDoc } from './model'

export type ConformRole = 'hit' | 'accent' | 'stop'
export interface ConformAnchor {
  /** seconds from the score's start */
  t: number
  role: ConformRole
  /** seconds of silence right before the anchor (a rest bar with cutTails) */
  silenceBefore?: number
}
export interface ConformOptions {
  /** seconds an eighth note lasts */
  pulse?: number
  /** quarter notes a minute (pulse = 30 / tempo) */
  tempo?: number
  /** section ids already in the score: the plan's sections take other ids */
  taken?: readonly string[]
  /** the score's auto tracks: silenced in the rest bars (they would go on with the chord) */
  autoTracks?: readonly string[]
}
export interface PlanAnchor {
  /** the anchor's index in the input */
  index: number
  t: number
  role: ConformRole
  /** the plan's bar it falls in, from 1 */
  bar: number
  /** the eighth of the bar it is on, from 1 */
  beat: number
  /** the group of the bar it starts, from 1; none when it starts no group */
  group?: number
  /** its distance from that eighth, in ms */
  errorMs: number
}
export interface PlanBar {
  /** from 1, in play order */
  bar: number
  section: string
  /** the bar of its section, from 1 */
  sectionBar: number
  start: number
  end: number
  timeSig: [number, 8]
  /** eighths per group: 2s then 3s */
  grouping: number[]
  /** quarter notes a minute */
  tempo: number
  rest?: true
  /** a bar slowed so the next bar line lands on an anchor off the grid */
  rit?: true
}
export interface ConformPlan {
  pulse: number
  tempo: number
  /** how many anchors sit on the pulse's grid from the first one (within 2 ms) */
  grid: number
  bars: PlanBar[]
  anchors: PlanAnchor[]
  /** the plan's last bar line, in seconds */
  end: number
  /** the music_apply batch that writes the plan as new sections */
  ops: Record<string, unknown>[]
}

export class ConformError extends Error {
  constructor(
    message: string,
    /** the anchor it is about */
    readonly index?: number,
  ) {
    super(message)
  }
}

/** seconds an anchor may be off a grid line and still count as on it */
const GRID_TOLERANCE = 0.002
/** the tempo range a found pulse is looked for in */
const FIND_TEMPO = { min: 60, max: 180 }
/** a hit closer than this many eighths after a bar line starts a group, not a bar */
const MIN_BAR = 4
const MAX_BAR = 8
const CLOSING_BAR = 6
const DEFAULT_TEMPO = 100
const ROLES: readonly ConformRole[] = ['hit', 'accent', 'stop']

const round6 = (x: number) => Math.round(x * 1e6) / 1e6

/** 2s then 3s, as many 3s as fit: 4 = 2+2, 5 = 2+3, 6 = 3+3, 7 = 2+2+3, 8 = 2+3+3. */
function groupsOf(m: number): number[] {
  if (m < 2) return [m]
  let threes = Math.floor(m / 3)
  while ((m - 3 * threes) % 2) threes--
  return [...Array<number>((m - 3 * threes) / 2).fill(2), ...Array<number>(threes).fill(3)]
}

/** A run of eighths cut into bars of at most 8, balanced, longer bars first. */
function chunks(m: number): number[] {
  const n = Math.ceil(m / MAX_BAR)
  const base = Math.floor(m / n)
  return Array.from({ length: n }, (_, i) => base + (i < m % n ? 1 : 0))
}

/**
 * `n` eighths as bars of groups, every offset in `starts` (eighths from the start) a group
 * start where it can be (not one eighth from another boundary).
 */
function barsOf(n: number, starts: number[]): number[][] {
  const bounds = [0]
  for (const s of [...new Set(starts)].sort((a, b) => a - b))
    if (s - bounds.at(-1)! >= 2 && n - s >= 2) bounds.push(s)
  bounds.push(n)
  const bars: number[][] = []
  let bar: number[] = []
  let length = 0
  for (let i = 1; i < bounds.length; i++)
    for (const chunk of chunks(bounds[i]! - bounds[i - 1]!)) {
      if (length && length + chunk > MAX_BAR) {
        bars.push(bar)
        bar = []
        length = 0
      }
      bar.push(...groupsOf(chunk))
      length += chunk
    }
  if (bar.length) bars.push(bar)
  return bars
}

interface Draft {
  eighths: number
  grouping: number[]
  /** seconds it lasts */
  seconds: number
  rest?: true
  rit?: true
  /** a new section starts at this bar */
  section?: 'cue' | 'gap'
}

/** The pulse: the longest one in the musical range with the most anchors on its grid. */
function findPulse(anchors: ConformAnchor[]): number {
  const t0 = anchors[0]!.t
  const offsets = anchors.slice(1).map((a) => a.t - t0)
  let best = { pulse: 30 / DEFAULT_TEMPO, count: 0 }
  const lo = 30 / FIND_TEMPO.max
  const hi = 30 / FIND_TEMPO.min
  for (const d of offsets)
    for (let k = Math.max(1, Math.ceil(d / hi - 1e-9)); d / k >= lo - 1e-12; k++) {
      const pulse = d / k
      if (pulse > hi + 1e-12) continue
      const count = offsets.filter((o) => onGrid(o, pulse)).length
      if (count > best.count || (count === best.count && pulse > best.pulse + 1e-9))
        best = { pulse, count }
    }
  return 30 / round6(30 / best.pulse)
}

const onGrid = (offset: number, pulse: number) =>
  Math.abs(offset - Math.round(offset / pulse) * pulse) <= GRID_TOLERANCE &&
  Math.round(offset / pulse) >= 1

function validate(anchors: readonly ConformAnchor[]) {
  if (!anchors.length) throw new ConformError('give at least one anchor')
  anchors.forEach((a, i) => {
    if (!a || typeof a.t !== 'number' || !Number.isFinite(a.t) || a.t < 0)
      throw new ConformError(`anchor ${i}: t must be seconds, 0 or more`, i)
    if (!ROLES.includes(a.role))
      throw new ConformError(`anchor ${i}: role must be hit, accent or stop`, i)
    if (
      a.silenceBefore !== undefined &&
      (typeof a.silenceBefore !== 'number' ||
        !Number.isFinite(a.silenceBefore) ||
        a.silenceBefore < 0)
    )
      throw new ConformError(`anchor ${i}: silenceBefore must be seconds, 0 or more`, i)
    if (i && a.t <= anchors[i - 1]!.t)
      throw new ConformError(
        `anchor ${i}: anchors must increase in t (${a.t} s after ${anchors[i - 1]!.t} s)`,
        i,
      )
  })
}

function basePulse(anchors: ConformAnchor[], options: ConformOptions): number {
  const tempo =
    options.tempo ?? (options.pulse !== undefined ? 30 / options.pulse : 30 / findPulse(anchors))
  if (!Number.isFinite(tempo) || tempo < BPM_RANGE.min || tempo > BPM_RANGE.max)
    throw new ConformError(
      `the tempo must be ${BPM_RANGE.min}-${BPM_RANGE.max} BPM (a pulse of ${30 / BPM_RANGE.max}-${30 / BPM_RANGE.min} s)`,
    )
  return options.pulse ?? 30 / tempo
}

/**
 * The bars of the span from a bar line to the next one (`seconds` long), with the anchors
 * inside it at `inner` seconds from its start and `rest` seconds of silence at its end.
 */
function fitSpan(
  seconds: number,
  inner: number[],
  rest: number,
  pulse: number,
  index: number,
): Draft[] {
  const music = seconds - rest
  if (music < pulse / 2 - 1e-9)
    throw new ConformError(
      rest > 0
        ? `anchor ${index}: silenceBefore ${rest} s leaves no time after the bar line before it (${round6(seconds)} s)`
        : `anchor ${index}: ${round6(seconds)} s after the bar line before it is too short for a bar (an eighth is ${round6(pulse)} s)`,
      index,
    )
  const units = music / pulse
  const exact =
    Math.abs(units - Math.round(units)) * pulse <= GRID_TOLERANCE && Math.round(units) >= 1
  const n = exact ? Math.round(units) : Math.max(1, Math.floor(units))
  const starts = inner.map((x) => Math.round(x / pulse)).filter((s) => s > 0 && s < n)
  const bars: Draft[] = barsOf(n, starts).map((grouping) => {
    const eighths = grouping.reduce((a, b) => a + b, 0)
    return { eighths, grouping, seconds: eighths * pulse }
  })
  if (exact) {
    // a span on the grid within 2 ms: its bar lines exact
    const scale = music / (n * pulse)
    for (const b of bars) b.seconds *= scale
  } else {
    const last = bars.at(-1)!
    last.seconds += music - n * pulse
    if (last.seconds > last.eighths * pulse) last.rit = true
  }
  if (rest > 0) {
    const eighths = Math.min(MAX_BAR, Math.max(1, Math.round(rest / pulse)))
    bars.push({ eighths, grouping: groupsOf(eighths), seconds: rest, rest: true, section: 'gap' })
  }
  return bars
}

/** The bar plan for `anchors` (docs/spec/music/cli-and-acceptance.md, Film timing). */
export function conformPlan(
  anchors: readonly ConformAnchor[],
  options: ConformOptions = {},
): ConformPlan {
  validate(anchors)
  const list = [...anchors]
  const pulse = basePulse(list, options)
  const tempo = round6(30 / pulse)
  const drafts: Draft[] = []
  const add = (bars: Draft[]) => {
    for (const b of bars) {
      // the bar after a gap starts a new section
      if (!b.section && drafts.at(-1)?.rest) b.section = 'cue'
      drafts.push(b)
    }
  }
  // the pickup: from 0 to the first anchor
  if (list[0]!.t > 0) add(fitSpan(list[0]!.t, [], list[0]!.silenceBefore ?? 0, pulse, 0))
  for (let i = 0; i < list.length;) {
    const from = list[i]!.t
    const inner: number[] = []
    let j = i + 1
    for (; j < list.length; j++) {
      const a = list[j]!
      const offset = a.t - from
      if (a.role === 'accent') inner.push(offset)
      else if (
        a.role === 'hit' &&
        !a.silenceBefore &&
        onGrid(offset, pulse) &&
        Math.round(offset / pulse) < MIN_BAR
      )
        inner.push(offset)
      else break
    }
    if (j === list.length) {
      // the last bar line: the inner anchors and a closing bar of six eighths at least
      const tail = Math.max(...inner.map((x) => Math.round(x / pulse) + 2), CLOSING_BAR)
      add(fitSpan(tail * pulse, inner, 0, pulse, i))
      break
    }
    add(fitSpan(list[j]!.t - from, inner, list[j]!.silenceBefore ?? 0, pulse, j))
    i = j
  }
  return finish(drafts, list, pulse, tempo, options)
}

function finish(
  drafts: Draft[],
  anchors: ConformAnchor[],
  pulse: number,
  tempo: number,
  options: ConformOptions,
): ConformPlan {
  const used = new Set(options.taken)
  const counters = { cue: 0, gap: 0 }
  const freshId = (kind: 'cue' | 'gap') => {
    let id: string
    do id = `${kind}${++counters[kind]}`
    while (used.has(id))
    used.add(id)
    return id
  }
  const bars: PlanBar[] = []
  let section = ''
  let sectionBar = 0
  let start = 0
  drafts.forEach((d, i) => {
    if (!i || d.section) {
      section = freshId(d.section ?? 'cue')
      sectionBar = 0
    }
    // tempo to 6 decimals; the bar times follow the stored tempo, as the score's do
    const bpm = round6((d.eighths / 2) * (60 / d.seconds))
    if (bpm < BPM_RANGE.min || bpm > BPM_RANGE.max)
      throw new ConformError(
        `bar ${i + 1} would need ${bpm} BPM (${BPM_RANGE.min}-${BPM_RANGE.max}): move the anchors apart or give another pulse`,
      )
    const end = start + (d.eighths / 2) * (60 / bpm)
    bars.push({
      bar: i + 1,
      section,
      sectionBar: ++sectionBar,
      start,
      end,
      timeSig: [d.eighths, 8],
      grouping: d.grouping,
      tempo: bpm,
      ...(d.rest ? { rest: true as const } : {}),
      ...(d.rit ? { rit: true as const } : {}),
    })
    start = end
  })
  return {
    pulse,
    tempo,
    grid: 1 + anchors.slice(1).filter((a) => onGrid(a.t - anchors[0]!.t, pulse)).length,
    bars,
    anchors: anchors.map((a, index) => placeAnchor(a, index, bars)),
    end: start,
    ops: planOps(bars, options.autoTracks ?? []),
  }
}

function placeAnchor(a: ConformAnchor, index: number, bars: PlanBar[]): PlanAnchor {
  let bar = bars[0]!
  for (const b of bars) if (b.start <= a.t + 1e-6) bar = b
  const eighth = (bar.end - bar.start) / bar.timeSig[0]
  const at = Math.round((a.t - bar.start) / eighth)
  // to the microsecond: the stored tempos' rounding is far below it
  const errorMs = Math.round((a.t - (bar.start + at * eighth)) * 1e6) / 1e3 || 0
  let group: number | undefined
  let sum = 0
  bar.grouping.forEach((g, k) => {
    if (sum === at) group = k + 1
    sum += g
  })
  return {
    index,
    t: a.t,
    role: a.role,
    bar: bar.bar,
    beat: at + 1,
    ...(group !== undefined ? { group } : {}),
    errorMs,
  }
}

/** The ops that write the plan: its sections, their bars' meter and tempo, the gaps' cut, the form. */
function planOps(bars: PlanBar[], autoTracks: readonly string[]): Record<string, unknown>[] {
  const ops: Record<string, unknown>[] = []
  const sections = [...new Set(bars.map((b) => b.section))]
  for (const id of sections) {
    const own = bars.filter((b) => b.section === id)
    const gap = own.every((b) => b.rest)
    ops.push({
      op: 'add_section',
      id,
      name: `${gap ? 'Gap' : 'Cue'} ${id.replace(/^\D+/, '')}`,
      bars: own.length,
      inForm: false,
    })
    own.forEach((b, k) => {
      const before = own[k - 1]
      const changes = {
        ...(!before || before.timeSig[0] !== b.timeSig[0] ? { timeSig: b.timeSig } : {}),
        ...(!before || before.tempo !== b.tempo ? { tempo: b.tempo } : {}),
      }
      if (Object.keys(changes).length)
        ops.push({ op: 'set_bar', section: id, bar: b.sectionBar, ...changes })
    })
    if (gap) {
      ops.push({ op: 'set_section_mix', section: id, cutTails: true })
      for (const track of autoTracks)
        ops.push({ op: 'set_track_pattern', track, section: id, pattern: null })
    }
  }
  ops.push({ op: 'set_form', form: sections })
  return ops
}

export interface TimelineEntry {
  /** from 1, in play order */
  bar: number
  section: string
  sectionBar: number
  /** seconds */
  start: number
  /** quarter notes a minute at the bar's start */
  tempo: number
  meter: string
}

/** Each played bar in form order with its start second, tempo and meter, and the score's end. */
export function scoreTimeline(doc: MusicDoc): { bars: TimelineEntry[]; end: number } {
  const arrangement = arrange(doc)
  const bars = arrangement.bars.map((t, i) => {
    let spb = arrangement.secondsPerBeat
    for (const s of arrangement.tempo) if (s.beat <= t.start + 1e-9) spb = s.spb
    return {
      bar: i + 1,
      section: t.section.id,
      sectionBar: t.bar,
      start: secondsAt(arrangement, t.start),
      tempo: round6(60 / spb),
      meter: `${t.timeSig[0]}/${t.timeSig[1]}`,
    }
  })
  return { bars, end: secondsAt(arrangement, arrangement.totalBeats) }
}
