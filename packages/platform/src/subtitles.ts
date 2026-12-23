// SPDX-License-Identifier: Apache-2.0
// Subtitle files: SubRip (.srt) and WebVTT (.vtt) read into cues and written from them, the
// one copy the video editor, Code & Text and the CLI share (docs/spec/video.md, 10;
// docs/spec/conversions.md, 5); Advanced SubStation Alpha (.ass) written, with a karaoke tag
// per word when a cue has word times, and cues made from speech's word times
// (docs/spec/tts.md, 5). Times, text and line breaks are kept; cue settings, notes and style
// blocks are dropped on reading; a byte-order mark, CRLF and comma or dot decimals are
// accepted. Pure: no DOM.

/** a spoken word's time in a cue, ms on the same clock as the cue */
export interface CueWord {
  t0: number
  t1: number
  text: string
}

/** a cue as a subtitle file holds it, ms */
export interface SubtitleCue {
  start: number
  end: number
  text: string
  /** its words' times (narration), for karaoke captions */
  words?: CueWord[]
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

/** `h:mm:ss.cc` from centiseconds */
function assTime(cs: number): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const t = Math.max(0, cs)
  return `${Math.floor(t / 360_000)}:${two(Math.floor((t % 360_000) / 6000))}:${two(Math.floor((t % 6000) / 100))}.${two(t % 100)}`
}

/** Han, kana, CJK marks and the scripts written without spaces between words (Thai, Lao,
 *  Burmese, Khmer): no space between such words */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Myanmar}\p{Script=Khmer}\u3000-\u303f\uff00-\uffef]/u

/** the space between two words: none where either side is written without spaces */
const gap = (before: string, after: string) =>
  before && !UNSPACED.test(before.at(-1)!) && !UNSPACED.test(after[0] ?? '') ? ' ' : ''

/** words as text, spaced as the language spaces them */
const joinWords = (words: readonly { text: string }[]): string =>
  words.reduce((out, { text }) => out + gap(out, text) + text, '')

/** text in an ASS line: no override blocks or escapes from the text itself */
const assText = (text: string) =>
  fileText(text)
    .replace(/[{]/g, '(')
    .replace(/[}]/g, ')')
    .replace(/\\/g, '\u2216')
    .replace(/\n/g, '\\N')

/**
 * The cues as an ASS file for a `width` × `height` frame: white text with a dark outline at
 * the bottom; a cue with word times gets a karaoke tag (`{\k}`, centiseconds) per word, gaps
 * included. Times round to centiseconds and a cue never runs past the next one's start.
 */
export function writeAss(
  cues: readonly SubtitleCue[],
  { width = 1920, height = 1080 }: { width?: number; height?: number } = {},
): string {
  const size = Math.round(Math.min(width, height) * 0.05)
  const margin = Math.round(height * 0.05)
  const cs = (ms: number) => Math.round(ms / 10)
  const lines = cues.map((c, i) => {
    const start = cs(c.start)
    const next = cues[i + 1]
    const end = Math.max(start + 1, Math.min(cs(c.end), next ? cs(next.start) : Infinity))
    let text = assText(c.text)
    if (c.words?.length) {
      let at = start
      text = ''
      c.words.forEach((w, n) => {
        const space = n ? gap(c.words![n - 1]!.text, w.text) : ''
        const t0 = Math.min(Math.max(cs(w.t0), at), end)
        const t1 = Math.min(Math.max(cs(w.t1), t0), end)
        if (t0 > at) text += `{\\k${t0 - at}}`
        text += `${space}{\\k${t1 - t0}}${assText(w.text)}`
        at = t1
      })
    }
    return `Dialogue: 0,${assTime(start)},${assTime(end)},Default,,0,0,0,,${text}`
  })
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${Math.round(width)}`,
    `PlayResY: ${Math.round(height)}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Arial,${size},&H00FFFFFF,&H00A0A0A0,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,${Math.max(1, Math.round(size / 18))},0,2,${margin},${margin},${margin},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...lines,
    '',
  ].join('\r\n')
}

/** the shortest cue, ms (docs/spec/video.md, 10) */
const CUE_MIN_MS = 200

const CUE_CHARS = { en: 42, zh: 20 } as const
const SENTENCE_END = /[.!?。！？…]["'”’)）」』]*$/
const CLAUSE_MARK = /[,;:，；：、—]["'”’)）」』]*$/

/**
 * Captions from speech's word times (seconds, a mark's text joined to its word): cues of at
 * most about 42 characters (`en`) or 20 (`zh`), cut at every sentence end and, when a cue
 * would grow too long, after its last clause mark, else before the word; each cue at least
 * 200 ms. Cue and word times are ms, `at` ms added (where the speech starts on the video).
 * The words keep the caption word rules (docs/spec/video.md, 10, Word-timed captions): a
 * word starts no earlier than the one before ends, and a word left without time joins the
 * word after it (the last such the word before); a cue that would end within 200 ms of its
 * start joins the next one, so cues never overlap.
 */
export function wordsToCues(
  words: readonly CueWord[],
  lang: keyof typeof CUE_CHARS,
  at = 0,
): (SubtitleCue & { words: CueWord[] })[] {
  const ms = (seconds: number) => Math.round(at + seconds * 1000)
  const timed: CueWord[] = []
  let opening = ''
  for (const word of words) {
    const last = timed.at(-1)
    const t0 = Math.max(ms(word.t0), last?.t1 ?? -Infinity)
    const t1 = ms(word.t1)
    if (t1 > t0) {
      timed.push({ t0, t1, text: opening + gap(opening, word.text) + word.text })
      opening = ''
    } else opening += gap(opening, word.text) + word.text
  }
  const tail = timed.at(-1)
  if (opening && tail) tail.text += gap(tail.text, opening) + opening
  const groups: CueWord[][] = []
  let current: CueWord[] = []
  for (const word of timed) {
    if (current.length && [...joinWords([...current, word])].length > CUE_CHARS[lang]) {
      let cut = current.length
      for (let i = current.length - 2; i >= 0; i--)
        if (CLAUSE_MARK.test(current[i]!.text)) {
          cut = i + 1
          break
        }
      groups.push(current.slice(0, cut))
      current = current.slice(cut)
    }
    current.push(word)
    if (SENTENCE_END.test(word.text)) {
      groups.push(current)
      current = []
    }
  }
  if (current.length) groups.push(current)
  // a cue too short before the next one starts joins it
  for (let i = groups.length - 2; i >= 0; i--)
    if (groups[i + 1]![0]!.t0 - groups[i]![0]!.t0 < CUE_MIN_MS)
      groups.splice(i, 2, [...groups[i]!, ...groups[i + 1]!])
  return groups.map((group) => {
    const start = group[0]!.t0
    const end = Math.max(start + CUE_MIN_MS, group.at(-1)!.t1)
    return { start, end, text: joinWords(group), words: group }
  })
}
