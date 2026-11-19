// SPDX-License-Identifier: Apache-2.0
// Subtitle files: SubRip (.srt) and WebVTT (.vtt) read into cues and written from them, the
// one copy the video editor, Code & Text and the CLI share (docs/spec/video.md, 10;
// docs/spec/conversions.md, 5). Times, text and line breaks are kept; cue settings, notes and
// style blocks are dropped on reading; a byte-order mark, CRLF and comma or dot decimals are
// accepted. Pure: no DOM.

/** a cue as a subtitle file holds it, ms */
export interface SubtitleCue {
  start: number
  end: number
  text: string
}

/**
 * `basicTags`: the cue text is markup that keeps `<i>`, `<b>` and `<u>` (and writes `&`, `<`
 * and `>` as `&amp;`, `&lt;` and `&gt;`); without it the text is plain and every tag goes.
 */
interface SubtitleOptions {
  basicTags?: boolean
}

/** `00:01:02,500`, `01:02.500`, `1:02:03.5`: ms, or NaN */
function readTime(s: string): number {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(s.trim())
  if (!m) return Number.NaN
  const [, h = '0', min = '0', sec = '0', frac = '0'] = m
  return (
    Number(h) * 3_600_000 +
    Number(min) * 60_000 +
    Number(sec) * 1000 +
    Math.round(Number(frac.padEnd(3, '0')))
  )
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lrm: '‎',
  rlm: '‏',
}

/** character references as characters (unknown names stay as they are) */
const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all
    }
    return ENTITIES[name.toLowerCase()] ?? all
  })

/** `&`, `<` and `>` as WebVTT writes them */
const escapeCue = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** the three escapes of cue markup as characters, tags kept */
const unescapeCue = (text: string): string =>
  text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/**
 * A cue line without its markup: tags (`<c.x>`, `<v Ann>`, `<00:01.000>`), `{\an8}`
 * overrides and character references. With `basicTags`, `<i>`, `<b>` and `<u>` stay (as
 * `<i>` and `</i>`, without classes) and the text around them is escaped. A `<` that starts no
 * tag (`a < b`) is text.
 */
function cleanLine(line: string, basicTags: boolean): string {
  const source = line.replace(/\{\\[^}]*\}/g, '')
  let out = ''
  let last = 0
  for (const tag of source.matchAll(/<(?=[/a-z0-9])[^<>]*>/gi)) {
    const text = decode(source.slice(last, tag.index))
    out += basicTags ? escapeCue(text) : text
    const basic = basicTags && /^<(\/?)([ibu])(?=[\s.>])/i.exec(tag[0])
    if (basic) out += `<${basic[1]}${basic[2]!.toLowerCase()}>`
    last = tag.index + tag[0].length
  }
  const rest = decode(source.slice(last))
  return out + (basicTags ? escapeCue(rest) : rest)
}

/**
 * The cues of an SRT or a WebVTT file, in the file's order; blocks without a well-formed
 * time line (the `WEBVTT` header, `NOTE`, `STYLE` and `REGION` blocks) are skipped, and
 * cue numbers and identifiers dropped.
 */
export function readSubtitles(source: string, options: SubtitleOptions = {}): SubtitleCue[] {
  const text = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const out: SubtitleCue[] = []
  for (const block of text.split(/\n[ \t]*\n/)) {
    const lines = block.split('\n')
    const at = lines.findIndex((l) => l.includes('-->'))
    if (at < 0) continue
    // a VTT note or style block has no time line before its own text
    if (/^(NOTE|STYLE|REGION)\b/.test(lines[0]!) && at > 0) continue
    const [from = '', rest = ''] = lines[at]!.split('-->')
    // cue settings (`align:start line:0`) follow the end time
    const start = readTime(from)
    const end = readTime(rest.trim().split(/\s+/)[0] ?? '')
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    const body = lines
      .slice(at + 1)
      .map((line) => cleanLine(line, options.basicTags === true))
      .join('\n')
      .trim()
    out.push({ start, end, text: body })
  }
  return out
}

/** `hh:mm:ss,mmm` (SRT) or `hh:mm:ss.mmm` (VTT) */
function writeTime(ms: number, sep: ',' | '.'): string {
  const t = Math.max(0, Math.round(ms))
  const h = Math.floor(t / 3_600_000)
  const m = Math.floor((t % 3_600_000) / 60_000)
  const s = Math.floor((t % 60_000) / 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(h)}:${two(m)}:${two(s)}${sep}${String(t % 1000).padStart(3, '0')}`
}

/** a cue's text in a file: no blank line inside it (that would end the cue) */
const fileText = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l)
    .join('\n')

/**
 * The cues as an SRT file, numbered from 1. `lineEnd` is CRLF by default, as SubRip players
 * expect; a text conversion passes LF.
 */
export function writeSrt(
  cues: readonly SubtitleCue[],
  options: SubtitleOptions & { lineEnd?: '\r\n' | '\n' } = {},
): string {
  const nl = options.lineEnd ?? '\r\n'
  return cues
    .map((c, i) => {
      const text = fileText(options.basicTags ? unescapeCue(c.text) : c.text)
      return `${i + 1}${nl}${writeTime(c.start, ',')} --> ${writeTime(c.end, ',')}${nl}${text.replace(/\n/g, nl)}${nl}`
    })
    .join(nl)
}

/** the cues as a WebVTT file (plain text has `&`, `<` and `>` escaped; markup is written as it is) */
export function writeVtt(cues: readonly SubtitleCue[], options: SubtitleOptions = {}): string {
  return (
    'WEBVTT\n\n' +
    cues
      .map((c) => {
        const text = options.basicTags ? fileText(c.text) : escapeCue(fileText(c.text))
        return `${writeTime(c.start, '.')} --> ${writeTime(c.end, '.')}\n${text}\n`
      })
      .join('\n')
  )
}

/**
 * SRT as WebVTT and back, as Code & Text's Save As and the CLI's `convert` write them
 * (docs/spec/conversions.md, 5): basic tags kept, LF line ends.
 */
export const srtToVtt = (text: string): string =>
  writeVtt(readSubtitles(text, { basicTags: true }), { basicTags: true })

export const vttToSrt = (text: string): string =>
  writeSrt(readSubtitles(text, { basicTags: true }), { basicTags: true, lineEnd: '\n' })
