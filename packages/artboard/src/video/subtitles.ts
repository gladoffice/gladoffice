// SPDX-License-Identifier: Apache-2.0
// Subtitle files (docs/spec/video.md, 10): SubRip (.srt) and WebVTT (.vtt) read into cues
// and written from them. Times, text and line breaks are kept; inline tags, cue settings,
// notes and style blocks are dropped on reading; a byte-order mark, CRLF and comma or dot
// decimals are accepted. Pure: no DOM.

/** a cue as a subtitle file holds it, ms */
export interface SubtitleCue {
  start: number
  end: number
  text: string
}

export type SubtitleFormat = 'srt' | 'vtt'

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
  nbsp: '\u00a0',
  lrm: '\u200e',
  rlm: '\u200f',
}

/** a cue line without its markup: tags (`<i>`, `<c.x>`, `<00:01.000>`), `{\an8}` overrides, entities */
function cleanLine(line: string): string {
  return line
    .replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
      if (name[0] === '#') {
        const code =
          name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
        return Number.isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : all
      }
      return ENTITIES[name.toLowerCase()] ?? all
    })
}

/**
 * The cues of an SRT or a WebVTT file (told apart by the `WEBVTT` header), in the file's
 * order; blocks without a well-formed time line are skipped.
 */
export function readSubtitles(source: string): SubtitleCue[] {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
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
      .map(cleanLine)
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

/** the cues as an SRT file (numbered from 1, CRLF line ends as SubRip players expect) */
export function writeSrt(cues: readonly SubtitleCue[]): string {
  return cues
    .map(
      (c, i) =>
        `${i + 1}\r\n${writeTime(c.start, ',')} --> ${writeTime(c.end, ',')}\r\n${fileText(c.text).replace(/\n/g, '\r\n')}\r\n`,
    )
    .join('\r\n')
}

/** the cues as a WebVTT file (`&`, `<` and `>` escaped) */
export function writeVtt(cues: readonly SubtitleCue[]): string {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return (
    'WEBVTT\n\n' +
    cues
      .map(
        (c) =>
          `${writeTime(c.start, '.')} --> ${writeTime(c.end, '.')}\n${escape(fileText(c.text))}\n`,
      )
      .join('\n')
  )
}

/** the cues in `format` */
export const writeSubtitles = (cues: readonly SubtitleCue[], format: SubtitleFormat): string =>
  format === 'srt' ? writeSrt(cues) : writeVtt(cues)

/** the media types of the two files */
export const SUBTITLE_TYPES: Record<SubtitleFormat, string> = {
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
}

/** a document's captions as a subtitle file (cues without text left out) */
export const captionsFile = (
  doc: { captions?: { cues: readonly SubtitleCue[] } },
  format: SubtitleFormat,
): string =>
  writeSubtitles(
    (doc.captions?.cues ?? []).filter((c) => c.text.trim()),
    format,
  )
