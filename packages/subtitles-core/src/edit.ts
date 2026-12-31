// SPDX-License-Identifier: Apache-2.0
// Edits of a subtitle document (docs/spec/subtitles.md, 6): pure, a document in and a new one
// out, the same one when nothing changes. The editor and the agent operations call these.
import { tidy, type Cue, type SubtitleDoc } from './document'
import { roomFor } from './lrc'
import { markupParts } from './markup'
import { INLINE_STAMP, readTime, timeLike } from './time'

export type EditProblem =
  | 'noCue'
  | 'notNeighbours'
  /** a time would be before 0 */
  | 'beforeZero'
  /** the split is not inside the cue */
  | 'outside'
  /** two sync points that do not run forward */
  | 'badPoints'
  | 'badPattern'

/** an edit that cannot be done; the document is as it was */
export class SubtitleEditError extends Error {
  readonly code: EditProblem
  constructor(code: EditProblem, message: string) {
    super(message)
    this.code = code
  }
}

/** the cues an edit acts on, by id; undefined: all */
type Ids = readonly number[] | undefined

const snap = (doc: SubtitleDoc, ms: number) => Math.max(0, Math.round(ms / doc.grid) * doc.grid)

function indexOf(doc: SubtitleDoc, id: number): number {
  const at = doc.cues.findIndex((cue) => cue.id === id)
  if (at < 0) throw new SubtitleEditError('noCue', `no cue ${id}`)
  return at
}

const newId = (doc: SubtitleDoc) => doc.cues.reduce((max, { id }) => Math.max(max, id), 0) + 1

/** every cue of `ids` through `change`; the same document when each comes back as it was */
function mapCues(doc: SubtitleDoc, ids: Ids, change: (cue: Cue) => Cue): SubtitleDoc {
  const chosen = ids && new Set(ids)
  for (const id of chosen ?? []) indexOf(doc, id)
  let changed = false
  const cues = doc.cues.map((cue) => {
    if (chosen && !chosen.has(cue.id)) return cue
    const next = change(cue)
    if (next.start === cue.start && next.end === cue.end && next.text === cue.text) return cue
    changed = true
    return next
  })
  return changed ? { ...doc, cues } : doc
}

export const setCue = (
  doc: SubtitleDoc,
  id: number,
  patch: { start?: number; end?: number; text?: string },
): SubtitleDoc => {
  const edited = mapCues(doc, [id], (cue) => ({
    ...cue,
    ...(patch.start === undefined ? {} : { start: snap(doc, patch.start) }),
    ...(patch.end === undefined ? {} : { end: snap(doc, patch.end) }),
    ...(patch.text === undefined ? {} : { text: tidy(doc.format, patch.text) }),
  }))
  // after the text: its word times count the offset that may be taken off
  return patch.start === undefined ? edited : roomFor(edited, snap(doc, patch.start))
}

/** a new cue after cue `after`, else in its place by time */
export function addCue(
  doc: SubtitleDoc,
  cue: { start: number; end: number; text: string },
  after?: number,
): { doc: SubtitleDoc; id: number } {
  const start = snap(doc, cue.start)
  const later = doc.cues.findIndex((other) => other.start > start)
  const at = after !== undefined ? indexOf(doc, after) + 1 : later < 0 ? doc.cues.length : later
  const id = newId(doc)
  const added = { id, start, end: snap(doc, cue.end), text: tidy(doc.format, cue.text) }
  const cues = [...doc.cues.slice(0, at), added, ...doc.cues.slice(at)]
  return { doc: roomFor({ ...doc, cues }, start), id }
}

export function deleteCues(doc: SubtitleDoc, ids: readonly number[]): SubtitleDoc {
  const gone = new Set(ids)
  for (const id of gone) indexOf(doc, id)
  return gone.size ? { ...doc, cues: doc.cues.filter((cue) => !gone.has(cue.id)) } : doc
}

/** the characters of a text outside its markup, each with its place in the text */
function visible(doc: SubtitleDoc, text: string): { char: string; at: number }[] {
  const chars: { char: string; at: number }[] = []
  for (const part of markupParts(doc.format, text)) {
    let { at } = part
    if (!part.markup)
      for (const char of part.text) {
        chars.push({ char, at })
        at += char.length
      }
  }
  return chars
}

/** the places (among the visible characters) where a line may be cut: line breaks, else words */
function cuts(chars: readonly string[]): number[] {
  const breaks = chars.flatMap((char, i) => (char === '\n' ? [i] : []))
  if (breaks.length) return breaks
  const found: number[] = []
  let at = 0
  let word = false
  // a script without spaces is cut between its words, or after its punctuation
  for (const { segment, isWordLike } of new Intl.Segmenter(undefined, {
    granularity: 'word',
  }).segment(chars.join(''))) {
    if (at && !segment.trim()) found.push(at)
    else if (isWordLike && (word || /[，。！？、；：…」』）】]/u.test(chars[at - 1] ?? '')))
      found.push(at)
    word = isWordLike === true
    at += [...segment].length
  }
  return found.filter((i) => i > 0 && i < chars.length)
}

/** the tags open at the end of `before`: what closes them there, and opens them again after it */
function openTags(doc: SubtitleDoc, before: string): { close: string; open: string } {
  const open: { name: string; tag: string }[] = []
  let overrides = ''
  for (const { text, markup } of markupParts(doc.format, before)) {
    if (!markup) continue
    const tag = /^<(\/?)([a-z][\w:]*)[^]*?(\/?)>$/i.exec(text)
    if (tag?.[1]) open.splice(Math.max(0, open.map((t) => t.name).lastIndexOf(tag[2]!)))
    else if (tag && !tag[3]) open.push({ name: tag[2]!, tag: text })
    // an override block holds to the line's end, but for what is timed from its start
    else if (text.startsWith('{'))
      overrides += (text.match(/\\(?:t\([^]*?\)(?=\\|\}|$)|[^\\}]+)/g) ?? [])
        .filter((part) => !/^\\(?:k|K|kf|ko|kt)\d|^\\(?:t|fade?|move)\(/.test(part))
        .join('')
  }
  return {
    close: open
      .map(({ name }) => `</${name}>`)
      .reverse()
      .join(''),
    open: (overrides && `{${overrides}}`) + open.map(({ tag }) => tag).join(''),
  }
}

/**
 * One cue as two, cut at `offset` in its text (the caret) or at `time`; the other follows from
 * it, and without either the cut is near the middle, at a line break or between words. `id` is
 * the second half's.
 */
export function splitCue(
  doc: SubtitleDoc,
  id: number,
  { offset, time }: { offset?: number; time?: number } = {},
): { doc: SubtitleDoc; id: number } {
  const at = indexOf(doc, id)
  const cue = doc.cues[at]!
  const { start, end, text } = cue
  const chars = visible(doc, text)
  let place = chars.length
  if (offset !== undefined) {
    const first = chars.findIndex((c) => c.at >= offset)
    if (first >= 0) place = first
  } else {
    const wanted = (time === undefined ? 0.5 : (time - start) / (end - start)) * chars.length
    let best = Number.POSITIVE_INFINITY
    for (const cut of cuts(chars.map((c) => c.char)))
      if (Math.abs(cut - wanted) < best) [best, place] = [Math.abs(cut - wanted), cut]
  }
  const from = chars[place]?.at ?? text.length
  const tags = openTags(doc, text.slice(0, from))
  const said = (part: typeof chars) => part.filter((c) => c.char.trim()).length
  const [one, two] = [said(chars.slice(0, place)), said(chars.slice(place))]
  const middle = snap(doc, time ?? start + (end - start) * (one && two ? one / (one + two) : 0.5))
  if (!(middle > start && middle < end))
    throw new SubtitleEditError('outside', `cue ${id} cannot be split there`)
  const next = newId(doc)
  const src = cue.src && { ...cue.src, at: -1 }
  const halves: Cue[] = [
    { ...cue, end: middle, text: text.slice(0, from).trimEnd() + tags.close },
    {
      id: next,
      start: middle,
      end,
      text: tags.open + text.slice(from).trimStart(),
      ...(src ? { src } : {}),
    },
  ]
  return {
    doc: { ...doc, cues: [...doc.cues.slice(0, at), ...halves, ...doc.cues.slice(at + 1)] },
    id: next,
  }
}

/** cues next to each other as one, which keeps the first one's place, id and settings */
export function mergeCues(doc: SubtitleDoc, ids: readonly number[]): SubtitleDoc {
  const at = [...new Set(ids)].map((id) => indexOf(doc, id)).sort((a, b) => a - b)
  const first = at[0] ?? 0
  if (at.length < 2 || at.at(-1)! - first !== at.length - 1)
    throw new SubtitleEditError('notNeighbours', 'only cues next to each other can be merged')
  const parts = doc.cues.slice(first, first + at.length)
  const merged: Cue = {
    ...parts[0]!,
    start: Math.min(...parts.map((cue) => cue.start)),
    end: Math.max(...parts.map((cue) => cue.end)),
    text: parts
      .map((cue) => cue.text)
      .filter((text) => text.trim())
      .join(doc.format === 'lrc' ? ' ' : '\n'),
  }
  return {
    ...doc,
    cues: [...doc.cues.slice(0, first), merged, ...doc.cues.slice(first + at.length)],
  }
}

/** every time of the cues through `to`, word times in the text too */
function retime(from: SubtitleDoc, ids: Ids, to: (ms: number) => number): SubtitleDoc {
  const time = (ms: number) => {
    const next = Math.round(to(ms))
    if (next < 0) throw new SubtitleEditError('beforeZero', 'a cue would start before 0')
    return snap(from, next)
  }
  const chosen = ids && new Set(ids)
  const first = from.cues.reduce(
    (min, { id, start }) => (!chosen || chosen.has(id) ? Math.min(min, to(start)) : min),
    Infinity,
  )
  const doc = first < 0 ? from : roomFor(from, first)
  const offset = doc.offset ?? 0
  return mapCues(doc, ids, (cue) => ({
    ...cue,
    start: time(cue.start),
    end: time(cue.end),
    text:
      doc.format === 'vtt' || doc.format === 'lrc'
        ? cue.text.replace(
            INLINE_STAMP,
            (_, stamp: string) =>
              // a word's time may lie before its cue, and so before 0
              `<${timeLike(stamp, Math.max(0, snap(doc, to(readTime(stamp) - offset)) + offset))}>`,
          )
        : cue.text,
  }))
}

export const shift = (doc: SubtitleDoc, ids: Ids, ms: number): SubtitleDoc =>
  retime(doc, ids, (t) => t + ms)

/** times multiplied, as another frame rate needs (made for 25 and shown at 24: 25 / 24) */
export const stretch = (doc: SubtitleDoc, ids: Ids, factor: number): SubtitleDoc =>
  retime(doc, ids, (t) => t * factor)

/** a time that is wrong and what it has to be, ms */
export interface SyncPoint {
  from: number
  to: number
}

/** shifts and stretches so that both points are where they have to be */
export function sync(
  doc: SubtitleDoc,
  ids: Ids,
  [a, b]: readonly [SyncPoint, SyncPoint],
): SubtitleDoc {
  const factor = (b.to - a.to) / (b.from - a.from)
  if (!(factor > 0 && Number.isFinite(factor)))
    throw new SubtitleEditError('badPoints', 'the two points must be apart and in the same order')
  return retime(doc, ids, (t) => a.to + (t - a.from) * factor)
}

export interface FindOptions {
  /** `find` is a pattern */
  regex?: boolean
  matchCase?: boolean
}

function findPattern(find: string, { regex, matchCase }: FindOptions): RegExp {
  try {
    return new RegExp(
      regex ? find : find.replace(/[$()*+./?[\\\]^{|}]/g, '\\$&'),
      matchCase ? 'gu' : 'giu',
    )
  } catch (error) {
    throw new SubtitleEditError('badPattern', (error as Error).message)
  }
}

/** the ids of the cues whose text has `find` outside its markup */
export function findText(doc: SubtitleDoc, find: string, options: FindOptions = {}): number[] {
  const pattern = findPattern(find, options)
  if (!find) return []
  return doc.cues
    .filter((cue) =>
      markupParts(doc.format, cue.text).some(
        (part) => !part.markup && part.text.search(pattern) >= 0,
      ),
    )
    .map((cue) => cue.id)
}

/** with `regex` the replacement may use `$1`, `$<name>` and `$&` */
export function replaceText(
  doc: SubtitleDoc,
  find: string,
  replacement: string,
  { ids, ...options }: FindOptions & { ids?: Ids } = {},
): { doc: SubtitleDoc; count: number } {
  const pattern = findPattern(find, options)
  let count = 0
  if (!find) return { doc, count }
  const next = mapCues(doc, ids, (cue) => {
    const text = markupParts(doc.format, cue.text)
      .map((part) => {
        if (part.markup) return part.text
        count += part.text.match(pattern)?.length ?? 0
        return options.regex
          ? part.text.replace(pattern, replacement)
          : part.text.replace(pattern, () => replacement)
      })
      .join('')
    return text === cue.text ? cue : { ...cue, text: tidy(doc.format, text) }
  })
  return { doc: next, count }
}

/** the cues in the order of their starts */
export function sortCues(doc: SubtitleDoc): SubtitleDoc {
  const cues = [...doc.cues].sort((a, b) => a.start - b.start)
  return cues.every((cue, i) => cue === doc.cues[i]) ? doc : { ...doc, cues }
}
