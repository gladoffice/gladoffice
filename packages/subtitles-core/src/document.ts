// SPDX-License-Identifier: Apache-2.0
// Subtitle files read and written without loss (docs/spec/subtitles.md, 1 and 2), and turned
// into another format with what that format cannot hold named (3 and 4). Pure: no DOM.
import { assBlock, newAss, readAss } from './ass'
import { findBlocks, timeLine, type BlockFormat } from './blocks'
import { around, joiner } from './join'
import { newLrc, readLrc, writeLrc } from './lrc'
import { documentLosses, ownLosses } from './losses'
import { fromBasic, hideReferences, showReferences, toBasic } from './markup'
import { timeLike, writeTime } from './time'
import { newTtml, readTtml, writeTtml } from './ttml'
import {
  LOSSES,
  untouched,
  type Cue,
  type Loss,
  type SubtitleDoc,
  type SubtitleFormat,
} from './model'

export * from './model'
export { plainText } from './markup'
export { readTime, writeTime } from './time'

/** the format a file's text is in, else the one its name says, else undefined */
export function subtitleFormat(text: string, name = ''): SubtitleFormat | undefined {
  const top = text.slice(0, 64 * 1024).replace(/^\uFEFF/, '')
  const named = /\.(srt|vtt|ass|ssa|sbv|ttml|dfxp|lrc)$/i.exec(name)?.[1]?.toLowerCase()
  if (/^WEBVTT(?:\s|$)/.test(top)) return 'vtt'
  if (/^\s*\[(?:Script Info|V4\+? Styles|Events)\]/im.test(top))
    return /^\s*(?:ScriptType\s*:\s*v4\.00\s*$|\[V4 Styles\])/im.test(top) ? 'ssa' : 'ass'
  if (/<(?:[\w.-]+:)?tt[\s>]/.test(top)) return 'ttml'
  if (/^[ \t]*\d+:\d{1,2}:\d{1,2}\.\d+[ \t]*,[ \t]*\d+:\d{1,2}:\d{1,2}\.\d+[ \t]*$/m.test(top))
    return 'sbv'
  if (/^[^\r\n]*\d:\d{1,2}[^\r\n]*-->/m.test(top)) return named === 'vtt' ? 'vtt' : 'srt'
  if (/^[ \t]*\[\d+:\d{1,2}(?:[.:]\d{1,3})?\]/m.test(top)) return 'lrc'
  return named === 'dfxp' ? 'ttml' : (named as SubtitleFormat | undefined)
}

const eolOf = (text: string): SubtitleDoc['eol'] =>
  (/\r\n|\n|\r/.exec(text)?.[0] as SubtitleDoc['eol'] | undefined) ?? '\n'

/** a cue's text in the file and as it is shown */
const shown = (raw: string, format: BlockFormat) => {
  const text = raw.replace(/\r\n?/g, '\n')
  return format === 'vtt'
    ? showReferences(text)
    : format === 'sbv'
      ? text.replace(/\[br\]/gi, '\n')
      : text
}

function readBlocks(text: string, format: BlockFormat): Partial<SubtitleDoc> {
  const { blocks, badTimes } = findBlocks(text, format)
  const leads: string[] = []
  let done = 0
  let firstNumber: number | undefined
  const cues = blocks.map((b, i): Cue => {
    leads.push(text.slice(done, b.from))
    done = b.to
    const src = {
      at: i,
      block: text.slice(b.from, b.to),
      start: b.start,
      end: b.end,
      text: shown(text.slice(b.body, b.to), format),
    }
    if (format === 'srt') {
      const n = srtNumber(src.block)
      if (i === 0) firstNumber = n
      else if (n !== firstNumber! + i) firstNumber = Number.NaN
    }
    return { id: i + 1, start: b.start, end: b.end, text: src.text, src }
  })
  return {
    cues,
    badTimes,
    ...(Number.isInteger(firstNumber) ? { firstNumber } : {}),
    ...around(text, leads, done),
  }
}

const EMPTY = { cues: [], eol: '\n', head: '', tail: '', leads: [], grid: 1, badTimes: [] } as const

/** a file's text (without its byte-order mark) as a document; `SubtitleReadError` when it cannot be */
export function readDocument(text: string, format: SubtitleFormat): SubtitleDoc {
  // a file of no bytes needs its format's header (`WEBVTT`, the ASS sections) with its first cue
  if (!text) return newDocument(format)
  const read =
    format === 'ass' || format === 'ssa'
      ? readAss(text, format)
      : format === 'ttml'
        ? readTtml(text)
        : format === 'lrc'
          ? readLrc(text)
          : readBlocks(text, format)
  return {
    ...EMPTY,
    ...(read.cues?.length === 0 && format === 'srt' ? { firstNumber: 1 } : {}),
    eol: eolOf(text),
    ...read,
    format,
  }
}

/** an empty document */
export function newDocument(format: SubtitleFormat): SubtitleDoc {
  const start: Partial<SubtitleDoc> =
    format === 'vtt'
      ? { head: 'WEBVTT\n\n' }
      : format === 'ass' || format === 'ssa'
        ? newAss(format)
        : format === 'ttml'
          ? newTtml()
          : format === 'lrc'
            ? newLrc()
            : format === 'srt'
              ? { firstNumber: 1 }
              : {}
  return { ...EMPTY, ...start, format }
}

const srtNumber = (block: string) => Number(/^\s*(\d+)\s*[\r\n]/.exec(block)?.[1] ?? Number.NaN)

/** an SRT, WebVTT or SBV cue; `number`: the one an SRT cue gets */
function textBlock(doc: SubtitleDoc, cue: Cue, number: number | undefined): string {
  const format = doc.format as BlockFormat
  const { src } = cue
  const nl = eolOf(src?.block ?? doc.eol)
  const lines = format === 'vtt' ? hideReferences(cue.text) : cue.text
  const body = lines.replace(
    /\n/g,
    format === 'sbv' && /\[br\]/i.test(src?.block ?? '') ? '[br]' : nl,
  )
  const withBody = (times: string) => (body ? `${times}${nl}${body}` : times)
  if (!src) {
    const sep = format === 'srt' ? ',' : '.'
    const [start, end] = [writeTime(cue.start, sep), writeTime(cue.end, sep)]
    if (format === 'sbv') return withBody(`${start.replace(/^0/, '')},${end.replace(/^0/, '')}`)
    return (number === undefined ? '' : number + nl) + withBody(`${start} --> ${end}`)
  }
  const [, first = '', firstEnd = '', rest = ''] = /^([^\r\n]*)(\r\n|\n|\r|$)([^]*)$/.exec(
    src.block,
  )!
  const named = !timeLine(first, format)
  const [, times = '', timesEnd = '', raw = ''] = named
    ? /^([^\r\n]*)(\r\n|\n|\r|$)([^]*)$/.exec(rest)!
    : ['', first, firstEnd, rest]
  // a WebVTT identifier names one cue; an SRT number follows the cue's place
  const name =
    !named || (format === 'vtt' && src.at < 0)
      ? ''
      : (number === undefined
          ? first
          : // 0001 stays four digits
            first.replace(/\d+/, (old) =>
              String(number).padStart(old.startsWith('0') ? old.length : 0, '0'),
            )) + firstEnd
  const [, indent, start, arrow, end, after = ''] = timeLine(times, format)!
  const line =
    indent! +
    (cue.start === src.start ? start! : timeLike(start!, cue.start)) +
    arrow! +
    (cue.end === src.end ? end! : timeLike(end!, cue.end)) +
    after
  return name + (cue.text === src.text ? line + timesEnd + raw : withBody(line))
}

/** the document as its file's text */
export function writeDocument(doc: SubtitleDoc): string {
  if (doc.format === 'lrc') return writeLrc(doc)
  if (doc.format === 'ttml') return writeTtml(doc)
  const ass = doc.format === 'ass' || doc.format === 'ssa'
  const out = joiner(doc, ass ? 1 : 2)
  const own = (cue: Cue) => !!cue.src && cue.src.at >= 0
  const taken = new Set(doc.cues.filter(own).map((cue) => srtNumber(cue.src!.block)))
  /** among numbers out of order a new cue and a copy still need one, as SRT has it */
  const numberOf = (cue: Cue, i: number): number | undefined => {
    if (doc.firstNumber !== undefined) return doc.firstNumber + i
    if (doc.format !== 'srt' || own(cue)) return undefined
    let number = i + 1
    while (taken.has(number)) number++
    taken.add(number)
    return number
  }
  let near = doc.cues.find((cue) => cue.src)?.src?.block
  doc.cues.forEach((cue, i) => {
    const { src } = cue
    const at = src && src.at >= 0 ? src.at : undefined
    const number = numberOf(cue, i)
    near =
      at !== undefined && untouched(cue) && doc.format !== 'srt'
        ? src!.block
        : ass
          ? assBlock(doc, cue, near)
          : textBlock(doc, cue, number)
    out.put(near, at)
  })
  return out.finish()
}

/**
 * The document in another format. Its cues keep their ids; `losses` names what the new format
 * cannot hold of it (empty: nothing is lost).
 */
export function convertDocument(
  doc: SubtitleDoc,
  format: SubtitleFormat,
): { doc: SubtitleDoc; losses: Loss[] } {
  if (format === doc.format) return { doc, losses: ownLosses(doc) }
  const lost = documentLosses(doc)
  const to = newDocument(format)
  const round = (ms: number) => {
    const time = Math.round(ms / to.grid) * to.grid
    if (time !== ms) lost.add('precision')
    return time
  }
  const cues = doc.cues.map(({ id, start, end, text }): Cue => ({
    id,
    start: round(start),
    end: round(end),
    text: tidy(format, fromBasic(format, toBasic(doc.format, text, lost), lost)),
  }))
  const converted = { ...to, cues }
  for (const loss of ownLosses(converted)) lost.add(loss)
  return { doc: converted, losses: LOSSES.filter((loss) => lost.has(loss)) }
}

/** a cue's text as its format can hold it: a blank line would end a cue of these */
export const tidy = (format: SubtitleFormat, text: string): string => {
  const lines = text.split(/\r\n?|\n/)
  const kept =
    format === 'srt' || format === 'vtt' || format === 'sbv'
      ? lines.map((line) => line.trimEnd()).filter(Boolean)
      : lines
  return kept.join('\n')
}

/**
 * A file's text in another format, as Code & Text's Save As and the CLI's `convert` write it: a
 * cue whose end is not after its start is left out (docs/spec/conversions.md, 5).
 */
export const convertText = (
  text: string,
  from: SubtitleFormat,
  to: SubtitleFormat,
): { text: string; cues: number; losses: Loss[] } =>
  convertToText(readDocument(text.replace(/^\uFEFF/, ''), from), to)

/** the same for a file already read (`openSubtitles`) */
export function convertToText(
  doc: SubtitleDoc,
  to: SubtitleFormat,
): { text: string; cues: number; losses: Loss[] } {
  const cues = doc.cues.filter((cue) => cue.end > cue.start)
  const { doc: converted, losses } = convertDocument({ ...doc, cues }, to)
  return { text: writeDocument(converted), cues: cues.length, losses }
}
