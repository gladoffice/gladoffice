// SPDX-License-Identifier: Apache-2.0
/**
 * The Marks tools (docs/spec/music.md, Editing marks): each control as `setExpression`
 * ops on the selected events, the same ops the AI tool uses. Free of Svelte and VexFlow.
 */
import {
  ACCENT_DYNAMICS,
  VOICE_NUMBERS,
  barEvents,
  eventPitches,
  sectionContexts,
  fretOn,
  stringsFor,
  tabOf,
  trackTab,
  timeVoice,
  voiceEvents,
  type Dynamic,
  type MusicDoc,
  type NoteEvent,
  type OrnamentType,
  type VoiceNo,
} from '@gladoffice/music-core'
import type { Address } from './controller.svelte'

/** What the tools work on: the shown notes track and the selected events, in score order. */
export interface MarkTarget {
  doc: MusicDoc
  track: string
  /** the selected events of one voice, in score order; one event for a position */
  selected: Address[]
}

type TremoloChoice = 'none' | '1' | '2' | '3' | 'unmeasured'
type OrnamentChoice = 'none' | 'trill' | 'trillLine' | OrnamentType
type HairpinChoice = 'none' | 'cresc' | 'dim' | 'crescText' | 'dimText'
type OttavaChoice = 'none' | '8va' | '8vb'
type TechChoice = 'none' | 'pizz' | 'arco'

/** Common expression words offered as presets; Italian, as musicians write them. */
export const EXPRESSION_PRESETS = [
  'dolce',
  'espressivo',
  'cantabile',
  'marcato',
  'solo',
  'morendo',
] as const

export type MarkOp = Record<string, unknown>
type Op = MarkOp
type Marks = Record<string, unknown>

/** One track event with its address, in written order: sections, bars, then onset and voice. */
interface Located {
  address: Address
  event: NoteEvent
}

function trackEvents(doc: MusicDoc, track: string): Located[] {
  const out: Located[] = []
  for (const section of doc.sections) {
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((bar, b) => {
      const events = barEvents(doc, bar, track, contexts[b]!.ticks)
      const timed = VOICE_NUMBERS.flatMap((voice) =>
        timeVoice(voiceEvents(events, voice)).map((t) => ({ ...t, voice })),
      )
      timed.sort((x, y) => x.start - y.start || x.voice - y.voice || x.index - y.index)
      for (const t of timed)
        out.push({
          address: {
            section: section.id,
            bar: b + 1,
            note: t.index + 1,
            ...(t.voice !== 1 ? { voice: t.voice as VoiceNo } : {}),
          },
          event: t.event,
        })
    })
  }
  return out
}

const key = (a: Address) => `${a.section}/${a.bar}/${a.voice ?? 1}/${a.note}`

function eventAt(doc: MusicDoc, track: string, a: Address): NoteEvent | undefined {
  const section = doc.sections.find((s) => s.id === a.section)
  const bar = section?.bars[a.bar - 1]
  if (!section || !bar) return undefined
  const ticks = sectionContexts(doc, section)[a.bar - 1]!.ticks
  return voiceEvents(barEvents(doc, bar, track, ticks), a.voice ?? 1)[a.note - 1]
}

const op = (target: MarkTarget, a: Address, marks: Marks): Op => ({
  op: 'setExpression',
  section: a.section,
  bar: a.bar,
  note: a.note,
  ...(a.voice && a.voice !== 1 ? { voice: a.voice } : {}),
  track: target.track,
  ...marks,
})

const pitched = (target: MarkTarget) =>
  target.selected.filter((a) => {
    const e = eventAt(target.doc, target.track, a)
    return !!e && e.pitch !== null && !e.grace
  })

/**
 * The one selected note (`pitch`: of a chord) on its track's tablature: null without one,
 * without tablature, or for a held note, whose string is that of the note it is tied from.
 */
export function tabString(target: MarkTarget | null, pitch?: number) {
  const track = target?.doc.tracks.find((t) => t.id === target.track)
  const at = target?.selected.length === 1 ? target.selected[0] : undefined
  const tab = tabOf(track)
  if (!target || !track || !tab || !at) return null
  const event = eventAt(target.doc, track.id, at)
  const pitches = event ? eventPitches(event) : []
  const index = pitch === undefined ? 0 : pitches.indexOf(pitch)
  if (!event || index < 0 || (pitches.length !== 1 && pitch === undefined)) return null
  const notes = trackTab(target.doc, track).get(event)
  if (notes?.[index]?.tied) return null
  return {
    /** 0: chosen by the rule */
    chosen: event.strings?.[index] ?? 0,
    choices: stringsFor(tab, pitches[index]!).map((string) => ({
      string,
      fret: fretOn(tab, string, pitches[index]!)!,
    })),
    set: (string: number): Op[] => [
      {
        op: 'setNote',
        section: at.section,
        bar: at.bar,
        note: at.note,
        ...(at.voice ? { voice: at.voice } : {}),
        track: track.id,
        // another note of the chord on that string gives it up
        strings: pitches.map((_, i) => {
          const other = event.strings?.[i] ?? 0
          return i === index ? string : other === string || notes?.[i]?.tied ? 0 : other
        }),
      },
    ],
  }
}

/** Slurs of the track as start and end events, numbers paired in written order. */
export function slurSpans(doc: MusicDoc, track: string) {
  const open = new Map<number, Address>()
  const out: { n: number; from: Address; to: Address }[] = []
  for (const { address, event } of trackEvents(doc, track)) {
    for (const n of event.slur?.end ?? []) {
      const from = open.get(n)
      open.delete(n)
      if (from) out.push({ n, from, to: address })
    }
    for (const n of event.slur?.start ?? []) open.set(n, address)
  }
  return out
}

/** A slur from the first selected event to the last: null when fewer than two notes. */
export function addSlur(target: MarkTarget): Op[] | null {
  const first = target.selected[0]
  const last = target.selected.at(-1)
  if (!first || !last || key(first) === key(last)) return null
  const all = trackEvents(target.doc, target.track)
  const used = new Set(all.flatMap(({ event }) => [...(event.slur?.start ?? [])]))
  let n = [...Array(16).keys()].map((i) => i + 1).find((i) => !used.has(i))
  if (!n) {
    // every number is in use somewhere: take one that is not open over the selection
    const at = (a: Address) => all.findIndex((x) => key(x.address) === key(a))
    const [lo, hi] = [at(first), at(last)]
    const busy = new Set(
      slurSpans(target.doc, target.track)
        .filter((s) => at(s.from) <= hi && at(s.to) >= lo)
        .map((s) => s.n),
    )
    n = [...Array(16).keys()].map((i) => i + 1).find((i) => !busy.has(i))
    if (!n) return null
  }
  const slurOf = (a: Address) => eventAt(target.doc, target.track, a)?.slur ?? {}
  const start = slurOf(first)
  const end = slurOf(last)
  return [
    op(target, first, { slur: { ...start, start: [...(start.start ?? []), n] } }),
    op(target, last, { slur: { ...end, end: [...(end.end ?? []), n] } }),
  ]
}

/** Remove every slur that starts or ends on a selected event (both of its ends). */
export function removeSlurs(target: MarkTarget): Op[] {
  const inside = new Set(target.selected.map(key))
  const all = slurSpans(target.doc, target.track)
  const spans = all.filter((s) => inside.has(key(s.from)) || inside.has(key(s.to)))
  const edits = new Map<string, { a: Address; start: number[]; end: number[] }>()
  const edit = (a: Address) => {
    let e = edits.get(key(a))
    if (!e) {
      const slur = eventAt(target.doc, target.track, a)?.slur ?? {}
      e = { a, start: [...(slur.start ?? [])], end: [...(slur.end ?? [])] }
      edits.set(key(a), e)
    }
    return e
  }
  for (const s of spans) {
    const from = edit(s.from)
    from.start.splice(from.start.indexOf(s.n), 1)
    const to = edit(s.to)
    to.end.splice(to.end.indexOf(s.n), 1)
  }
  // a start with no end (an open slur) on a selected event goes too
  const paired = new Set(all.map((s) => `${key(s.from)}#${s.n}`))
  for (const a of target.selected) {
    const starts = eventAt(target.doc, target.track, a)?.slur?.start ?? []
    const open = starts.filter((n) => !paired.has(`${key(a)}#${n}`))
    if (!open.length) continue
    const e = edit(a)
    e.start = e.start.filter((n) => !open.includes(n))
  }
  return [...edits.values()].map(({ a, start, end }) =>
    op(target, a, {
      slur:
        start.length || end.length
          ? { ...(start.length ? { start } : {}), ...(end.length ? { end } : {}) }
          : null,
    }),
  )
}

/** S: a slur over the selection, or off when exactly that slur is there. */
export function toggleSlur(target: MarkTarget): Op[] | null {
  const first = target.selected[0]
  const last = target.selected.at(-1)
  if (!first || !last) return null
  const exact = slurSpans(target.doc, target.track).some(
    (s) => key(s.from) === key(first) && key(s.to) === key(last),
  )
  return exact ? removeSlurs(target) : addSlur(target)
}

/** Tremolo slashes on every selected note (rests are skipped). */
export function setTremolo(target: MarkTarget, choice: TremoloChoice): Op[] | null {
  const notes = pitched(target)
  if (!notes.length) return null
  const trem =
    choice === 'none'
      ? null
      : choice === 'unmeasured'
        ? { marks: 3, unmeasured: true }
        : { marks: Number(choice) }
  return notes.map((a) => op(target, a, { trem }))
}

/** An ornament on every selected note; auxiliaries come from the key (setExpression). */
export function setOrnament(target: MarkTarget, choice: OrnamentChoice): Op[] | null {
  const notes = pitched(target)
  if (!notes.length) return null
  const orn =
    choice === 'none'
      ? null
      : choice === 'trillLine'
        ? { type: 'trill', line: true }
        : { type: choice }
  return notes.map((a) => op(target, a, { orn }))
}

/** A level dynamic at the first selected event; an accent dynamic on every selected note. */
export function setDynamic(target: MarkTarget, choice: Dynamic | 'none'): Op[] | null {
  const accent = (ACCENT_DYNAMICS as readonly string[]).includes(choice)
  const list = accent ? pitched(target) : target.selected.slice(0, 1)
  if (!list.length) return null
  return list.map((a) => op(target, a, { dyn: choice === 'none' ? null : choice }))
}

/** pizz. or arco from the first selected event on. */
export function setTechnique(target: MarkTarget, choice: TechChoice): Op[] | null {
  const first = target.selected[0]
  return first ? [op(target, first, { tech: choice === 'none' ? null : choice })] : null
}

/** The event after the last selected one in its voice, across bars and sections. */
function after(target: MarkTarget): Address | undefined {
  const last = target.selected.at(-1)
  if (!last) return undefined
  const voice = last.voice ?? 1
  const all = trackEvents(target.doc, target.track).filter(
    ({ address }) => (address.voice ?? 1) === voice,
  )
  return all[all.findIndex((x) => key(x.address) === key(last)) + 1]?.address
}

/** An 8va or 8vb bracket over the selection: the mark on the first, `end` on the next event. */
export function setOttava(target: MarkTarget, choice: OttavaChoice): Op[] | null {
  const first = target.selected[0]
  if (!first) return null
  const next = after(target)
  const ops: Op[] = []
  if (choice === 'none') {
    for (const a of target.selected)
      if (eventAt(target.doc, target.track, a)?.ottava) ops.push(op(target, a, { ottava: null }))
    if (next && eventAt(target.doc, target.track, next)?.ottava === 'end')
      ops.push(op(target, next, { ottava: null }))
    return ops
  }
  ops.push(op(target, first, { ottava: choice }))
  // marks inside the new bracket would cut it short
  for (const a of target.selected.slice(1))
    if (eventAt(target.doc, target.track, a)?.ottava) ops.push(op(target, a, { ottava: null }))
  if (next && !eventAt(target.doc, target.track, next)?.ottava)
    ops.push(op(target, next, { ottava: 'end' }))
  return ops
}

/** A hairpin (wedge or words) from the first selected event to the last. */
export function setHairpin(target: MarkTarget, choice: HairpinChoice): Op[] | null {
  const first = target.selected[0]
  const last = target.selected.at(-1)
  if (!first || !last) return null
  if (choice === 'none')
    return target.selected
      .filter((a) => {
        const e = eventAt(target.doc, target.track, a)
        return e?.hairpin || e?.hairpinText
      })
      .map((a) => op(target, a, { hairpin: null, hairpinText: null }))
  const dim = choice === 'dim' || choice === 'dimText'
  const words = choice === 'crescText' || choice === 'dimText'
  const ops = [
    op(target, first, {
      hairpin: dim ? 'dim' : 'cresc',
      hairpinText: words ? { text: dim ? 'dim.' : 'cresc.', dashes: true } : null,
    }),
  ]
  // a hairpin runs to the next mark: `end` at the last selected event, unless one is there
  const end = eventAt(target.doc, target.track, last)
  if (key(first) !== key(last) && end && !end.dyn)
    ops.push(op(target, last, { hairpin: 'end', hairpinText: null }))
  return ops
}

/** An expression word added at the first selected event (once). */
export function addWords(target: MarkTarget, word: string): Op[] | null {
  const first = target.selected[0]
  const text = word.trim().slice(0, 120)
  if (!first || !text) return null
  const words = eventAt(target.doc, target.track, first)?.words ?? []
  return words.includes(text) ? [] : [op(target, first, { words: [...words, text] })]
}

/** One expression word removed from the first selected event. */
export function removeWord(target: MarkTarget, word: string): Op[] | null {
  const first = target.selected[0]
  if (!first) return null
  const words = eventAt(target.doc, target.track, first)?.words ?? []
  return [op(target, first, { words: words.filter((w) => w !== word) })]
}

/** A rehearsal mark at the first selected event; an empty text removes it. */
export function setRehearsal(target: MarkTarget, mark: string): Op[] | null {
  const first = target.selected[0]
  if (!first) return null
  const text = mark.trim()
  return [op(target, first, { rehearsal: text || null })]
}

/** The next rehearsal letter after the track's last one: A, B, … Z, AA … */
export function nextRehearsal(doc: MusicDoc, track: string): string {
  const letters = trackEvents(doc, track)
    .map(({ event }) => event.rehearsal ?? '')
    .filter((r) => /^[A-Z]+$/.test(r))
  const last = letters.at(-1)
  if (!last) return 'A'
  const chars = [...last]
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== 'Z') {
      chars[i] = String.fromCharCode(chars[i]!.charCodeAt(0) + 1)
      return chars.join('')
    }
    chars[i] = 'A'
  }
  return 'A' + chars.join('')
}

/** The marks on the first selected event, as the controls show them. */
export function currentMarks(target: MarkTarget) {
  const first = target.selected[0]
  const e = first && eventAt(target.doc, target.track, first)
  const trem: TremoloChoice = !e?.trem
    ? 'none'
    : e.trem.unmeasured
      ? 'unmeasured'
      : (String(Math.min(3, e.trem.marks)) as TremoloChoice)
  const orn: OrnamentChoice = !e?.orn
    ? 'none'
    : e.orn.type === 'trill' && e.orn.line
      ? 'trillLine'
      : e.orn.type
  const hairpin: HairpinChoice =
    e?.hairpin === 'cresc' || e?.hairpin === 'dim'
      ? e.hairpinText
        ? (`${e.hairpin}Text` as const)
        : e.hairpin
      : 'none'
  const ottava: OttavaChoice = e?.ottava === '8va' || e?.ottava === '8vb' ? e.ottava : 'none'
  const slurred =
    !!first &&
    slurSpans(target.doc, target.track).some(
      (s) => key(s.from) === key(first) || key(s.to) === key(first),
    )
  return {
    dyn: (e?.dyn ?? 'none') as Dynamic | 'none',
    trem,
    orn,
    hairpin,
    ottava,
    tech: (e?.tech ?? 'none') as TechChoice,
    words: e?.words ?? [],
    rehearsal: e?.rehearsal ?? '',
    slurred,
  }
}
