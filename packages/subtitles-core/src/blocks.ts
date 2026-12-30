// SPDX-License-Identifier: Apache-2.0
// Where the cues of an SRT, WebVTT or SBV file are (docs/spec/subtitles.md, 2): offsets into
// the text, so whatever lies between two cues (a note, a style block, a line whose times
// cannot be read) stays known and is never lost.
import { CLOCK, readTime } from './time'

export type BlockFormat = 'srt' | 'vtt' | 'sbv'

interface Block {
  /** the cue number or identifier line, else the time line */
  from: number
  /** just past the last line with text, its line end left out */
  to: number
  /** the cue text's first character (`to` when it has none) */
  body: number
  start: number
  end: number
}

const ARROW = String.raw`[ \t]*(?:-{1,3}|[–—])>[ \t]*`
/** indent, start, arrow, end, and what follows (cue settings, SubRip coordinates) */
const TIMES = new RegExp(String.raw`^([ \t]*)(${CLOCK})(${ARROW})(${CLOCK})([ \t].*)?$`)
const SBV_TIMES = new RegExp(String.raw`^([ \t]*)(${CLOCK})([ \t]*,[ \t]*)(${CLOCK})([ \t]*)$`)

/** a time line's five parts, or null */
export const timeLine = (line: string, format: BlockFormat) =>
  (format === 'sbv' ? SBV_TIMES : TIMES).exec(line)

/** `badTimes`: the 1-based lines that look like a time line and cannot be read */
export function findBlocks(
  text: string,
  format: BlockFormat,
): { blocks: Block[]; badTimes: number[] } {
  const lines: { from: number; to: number; next: number }[] = []
  let at = 0
  for (const m of text.matchAll(/\r\n|\n|\r/g)) {
    lines.push({ from: at, to: m.index, next: m.index + m[0].length })
    at = m.index + m[0].length
  }
  if (at < text.length) lines.push({ from: at, to: text.length, next: text.length })
  const say = (i: number) => (lines[i] ? text.slice(lines[i].from, lines[i].to) : '')
  const blank = (i: number) => !say(i).trim()
  const isHeader = (i: number) => i === 0 && say(0).startsWith('WEBVTT')
  const digits = (i: number) => (/^\s*\d+\s*$/.test(say(i)) ? Number(say(i)) : undefined)

  const badTimes: number[] = []
  /** the lines a cue's text cannot run into: the next cue's or a broken cue's first one */
  const starts: { line: number; time?: RegExpExecArray; at: number }[] = []
  let note = false
  let last: number | undefined
  for (let i = 0; i < lines.length; i++) {
    const line = say(i)
    const opens = i === 0 || blank(i - 1)
    // with times below it, the word is the cue's own name
    if (format === 'vtt' && (opens || !line.trim()))
      note = /^(?:NOTE|STYLE|REGION)\b/.test(line) && !timeLine(say(i + 1), format)
    if (note) continue
    const time = timeLine(line, format)
    if (!time && !line.includes('-->')) continue
    let from = i
    const n = digits(i - 1)
    if (format === 'srt') {
      // digits right above the times are the cue's number, unless they end the text before it
      if (n !== undefined && (i === 1 || blank(i - 2) || n === (last ?? 0) + 1)) from = i - 1
    } else if (format === 'vtt' && !opens && (i === 1 || blank(i - 2)) && !isHeader(i - 1))
      from = i - 1
    if (!time) {
      // an arrow inside a cue's text is text; at a block's start it is a broken time line
      if (from !== 0 && !blank(from - 1)) continue
      if (format === 'vtt' && i === 0) continue
      badTimes.push(i + 1)
    }
    if (n !== undefined && from < i) last = n
    starts.push({ line: from, at: i, ...(time ? { time } : {}) })
  }

  const blocks: Block[] = []
  starts.forEach(({ line, time, at: t }, k) => {
    if (!time) return
    let stop = starts[k + 1]?.line ?? lines.length
    if (format === 'vtt')
      for (let i = t + 1; i < stop; i++)
        if (blank(i)) {
          stop = i
          break
        }
    while (stop > t + 1 && blank(stop - 1)) stop--
    const to = lines[stop - 1]!.to
    blocks.push({
      from: lines[line]!.from,
      to,
      body: stop > t + 1 ? lines[t]!.next : to,
      start: readTime(time[2]!),
      end: readTime(time[4]!),
    })
  })
  return { blocks, badTimes }
}
