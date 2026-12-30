// SPDX-License-Identifier: Apache-2.0
// Cue text between formats (docs/spec/subtitles.md, 3): every format's markup to basic markup
// (`<i>`, `<b>`, `<u>`, with `&`, `<` and `>` escaped) and back. What basic markup cannot hold
// is named in `lost`.
import { assCharacters, cleanLine, decodeReferences, escapeCue, unescapeCue } from './cues'
import type { Loss, SubtitleFormat } from './model'
import { INLINE_STAMP } from './time'

type Style = 'i' | 'b' | 'u'
const TAG = /<(?=[/a-z0-9])[^<>]*>/gi

const MARKUP: Readonly<Record<SubtitleFormat, RegExp | undefined>> = {
  srt: /<(?=[/a-z0-9])[^<>]*>|\{\\[^}]*\}/gi,
  vtt: TAG,
  ttml: /<[^<>]*>/g,
  ass: /\{[^}]*\}/g,
  ssa: /\{[^}]*\}/g,
  lrc: INLINE_STAMP,
  sbv: undefined,
}

interface TextPart {
  text: string
  /** its place in the cue's text */
  at: number
  /** a tag or an override block, not text that is read */
  markup: boolean
}

/** a cue's text cut into its markup and what stands between */
export function markupParts(format: SubtitleFormat, text: string): TextPart[] {
  const parts: TextPart[] = []
  let done = 0
  const add = (to: number, markup: boolean) => {
    if (to > done) parts.push({ text: text.slice(done, to), at: done, markup })
    done = to
  }
  const pattern = MARKUP[format]
  for (const tag of pattern ? text.matchAll(pattern) : []) {
    add(tag.index, false)
    add(tag.index + tag[0].length, true)
  }
  add(text.length, false)
  return parts
}

const mapLines = (text: string, line: (text: string) => string) =>
  text.split('\n').map(line).join('\n')

/** the parts of a text in their styles, well nested */
function styled(parts: readonly { text: string; on: ReadonlySet<Style> }[]): string {
  let out = ''
  let open: Style[] = []
  for (const { text, on } of [...parts, { text: '', on: new Set<Style>() }]) {
    if (!text && on.size) continue
    const keep = open.findIndex((style) => !on.has(style))
    const kept = keep < 0 ? open : open.slice(0, keep)
    out += open
      .slice(kept.length)
      .reverse()
      .map((style) => `</${style}>`)
      .join('')
    const added = [...on].filter((style) => !kept.includes(style))
    open = [...kept, ...added]
    out += added.map((style) => `<${style}>`).join('') + escapeCue(text)
  }
  return out
}

function assToBasic(text: string, lost: Set<Loss>): string {
  const on = new Set<Style>()
  const parts: { text: string; on: Set<Style> }[] = []
  let drawing = false
  for (const part of text.split(/(\{[^}]*\})/)) {
    if (!/^\{.*\}$/s.test(part)) {
      if (drawing) {
        if (part.trim()) lost.add('effects')
      } else
        parts.push({ text: part.replace(/\\h/g, '\u00a0').replace(/\\n/g, ' '), on: new Set(on) })
      continue
    }
    const inside = part.slice(1, -1)
    if (inside.replace(/\\[^\\]*/g, '').trim()) lost.add('notes')
    for (const [, tag = ''] of inside.matchAll(/\\([^\\]*)/g)) {
      const style = /^([ibu])(\d*)$/.exec(tag)
      const draw = /^p(\d+)$/.exec(tag)
      if (style) {
        // a bold weight (\b700) is bold; \i without a number is the style's own
        if (Number(style[2] || 0) > 0) on.add(style[1] as Style)
        else on.delete(style[1] as Style)
      } else if (draw) drawing = draw[1] !== '0'
      else if (/^(?:k|K|kf|ko|kt)\d/.test(tag)) lost.add('wordTimes')
      else if (/^(?:an?\d|pos|move|org|i?clip|q\d)/.test(tag)) lost.add('positions')
      else if (/^(?:t\(|fad)/.test(tag)) lost.add('effects')
      else if (tag.trim()) {
        lost.add('styles')
        if (/^r/.test(tag)) on.clear()
      }
    }
  }
  return styled(parts)
}

/** TTML's styled spans; other tags go */
function ttmlToBasic(source: string, lost: Set<Loss>): string {
  const text = source.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_all, raw: string) => escapeCue(raw))
  const parts: { text: string; on: Set<Style> }[] = []
  const stack: Set<Style>[] = [new Set()]
  let last = 0
  const say = (to: number) =>
    parts.push({ text: decodeReferences(text.slice(last, to)), on: stack.at(-1)! })
  for (const tag of text.matchAll(/<[^<>]*>/g)) {
    say(tag.index)
    last = tag.index + tag[0].length
    if (/^<[!?]/.test(tag[0])) lost.add('notes')
    else if (tag[0].startsWith('</')) {
      if (stack.length > 1) stack.pop()
    } else {
      const on = new Set(stack.at(-1)!)
      for (const [, name = '', , value = ''] of tag[0].matchAll(
        /([\w:.-]+)\s*=\s*(["'])(.*?)\2/g,
      )) {
        const key = name.replace(/^.*:/, '')
        if (key === 'fontStyle') on[value === 'normal' ? 'delete' : 'add']('i')
        else if (key === 'fontWeight') on[value === 'normal' ? 'delete' : 'add']('b')
        else if (key === 'textDecoration') on[value === 'underline' ? 'add' : 'delete']('u')
        else if (key === 'begin' || key === 'end' || key === 'dur') lost.add('wordTimes')
        else if (key === 'region' || key === 'origin') lost.add('positions')
        else if (key === 'agent') lost.add('speakers')
        else if (key !== 'space' && key !== 'lang' && key !== 'id') lost.add('styles')
      }
      if (!tag[0].endsWith('/>')) stack.push(on)
    }
  }
  say(text.length)
  return styled(parts)
}

/** a cue's text as basic markup */
export function toBasic(format: SubtitleFormat, text: string, lost: Set<Loss>): string {
  if (format === 'ass' || format === 'ssa') return assToBasic(text, lost)
  if (format === 'ttml') return ttmlToBasic(text, lost)
  if (format === 'sbv') return escapeCue(text)
  if (format === 'lrc')
    return escapeCue(
      text.replace(new RegExp(`${INLINE_STAMP.source}[ \t]?`, 'g'), () => {
        lost.add('wordTimes')
        return ''
      }),
    )
  if (format === 'srt')
    for (const [, tag = ''] of text.matchAll(/\{\\([^}]*)\}/g))
      lost.add(/^(?:an?\d|pos)/.test(tag) ? 'positions' : 'styles')
  for (const [tag] of text.matchAll(TAG))
    if (/^<\d/.test(tag)) lost.add('wordTimes')
    else if (/^<v[\s.]/i.test(tag)) lost.add('speakers')
    else if (!/^<\/?(?:[ibuv]>|(?:c|lang|ruby|rt|font)>)/i.test(tag) || /^<(?:ruby|rt)/i.test(tag))
      lost.add('styles')
  return mapLines(text, (line) => cleanLine(line, true))
}

/** basic markup as a cue's text in `format` */
export function fromBasic(format: SubtitleFormat, basic: string, lost: Set<Loss>): string {
  const plain = () => unescapeCue(basic.replace(/<\/?[ibu]>/g, ''))
  switch (format) {
    case 'srt':
      return unescapeCue(basic)
    case 'vtt':
      return basic
    case 'ass':
    case 'ssa':
      if (/[{}\\]/.test(basic)) lost.add('characters')
      return basic
        .split(/(<\/?[ibu]>)/)
        .map((part) => {
          const tag = /^<(\/?)([ibu])>$/.exec(part)
          return tag ? `{\\${tag[2]}${tag[1] ? 0 : 1}}` : assCharacters(unescapeCue(part))
        })
        .join('')
    case 'ttml':
      return basic
        .replace(/<i>/g, '<span tts:fontStyle="italic">')
        .replace(/<b>/g, '<span tts:fontWeight="bold">')
        .replace(/<u>/g, '<span tts:textDecoration="underline">')
        .replace(/<\/[ibu]>/g, '</span>')
    default: {
      if (/<[ibu]>/.test(basic)) lost.add('markup')
      const text = plain()
      if (format !== 'lrc' || !text.includes('\n')) return text
      lost.add('lineBreaks')
      return text.replace(/\s*\n\s*/g, ' ')
    }
  }
}

/** a cue's text as a viewer reads it, without markup */
export const plainText = (format: SubtitleFormat, text: string): string =>
  unescapeCue(toBasic(format, text, new Set()).replace(/<\/?[ibu]>/g, ''))

/**
 * A WebVTT or TTML cue's text with its references as characters, but for those that would
 * then read as markup (`&lt;b`, `&amp;lt;`).
 */
export const showReferences = (raw: string): string =>
  raw
    .replace(/&(?:lt|#60|#x3c);(?![/a-z0-9!?])/gi, '<')
    .replace(/&(?!amp;|lt;|#38;|#60;|#x26;|#x3c;)(?:#x[0-9a-f]+|#\d+|[a-z]+);/gi, decodeReferences)
    .replace(/&amp;(?!#?\w+;)/g, '&')

/** the text back in the file: `&` and `<` that start no reference and no tag as references */
export const hideReferences = (text: string): string =>
  text
    .replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+);)/gi, '&amp;')
    .replace(/<(?![/a-z0-9!?][^<>]*>)/gi, '&lt;')
    .replace(/-->/g, '--&gt;')
