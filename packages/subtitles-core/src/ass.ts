// SPDX-License-Identifier: Apache-2.0
// Advanced SubStation Alpha and SubStation Alpha (docs/spec/subtitles.md, 2): a cue is a
// `Dialogue:` line; styles, comments, fonts and every other field stay as the file has them.
import { assHeader, assTime } from './cues'
import { around } from './join'
import { readTime, timeLike } from './time'
import type { Cue, SubtitleDoc } from './model'

/** the events' fields when the file names none */
const FIELDS = 'Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
const fieldNames = (line: string) => line.split(',').map((name) => name.trim().toLowerCase())

/** a `Dialogue:` line's fields, the text whole with its commas; null when some are missing */
export function assFields(line: string, fields: readonly string[]): string[] | null {
  const parts = line.slice(line.indexOf(':') + 1).split(',')
  if (parts.length < fields.length) return null
  return [...parts.slice(0, fields.length - 1), parts.slice(fields.length - 1).join(',')]
}

export function readAss(text: string, format: 'ass' | 'ssa'): Partial<SubtitleDoc> {
  const cues: Cue[] = []
  const leads: string[] = []
  const badTimes: number[] = []
  let fields = fieldNames(FIELDS)
  let events = !/^[ \t]*\[/m.test(text)
  let done = 0
  let n = 0
  /** the end of the events' last line: where the first cue of an empty file goes */
  let inside = 0
  for (const m of text.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)) {
    const line = m[1]!
    n += 1
    const section = /^\s*\[([^\]]*)\]\s*$/.exec(line)
    if (section) events = section[1]!.trim().toLowerCase() === 'events'
    if (!events) continue
    if (line.trim()) inside = m.index + m[0].length
    const format = /^\s*Format\s*:(.*)$/i.exec(line)
    // the text is last by the format's own rule, so its commas are its own
    if (format && fieldNames(format[1]!).at(-1) === 'text') fields = fieldNames(format[1]!)
    if (!/^\s*Dialogue\s*:/i.test(line)) continue
    const parts = assFields(line, fields)
    const start = readTime(parts?.[fields.indexOf('start')] ?? '')
    const end = readTime(parts?.[fields.indexOf('end')] ?? '')
    if (!parts || Number.isNaN(start) || Number.isNaN(end)) {
      badTimes.push(n)
      continue
    }
    const shown = parts.at(-1)!.replace(/\\N/g, '\n')
    const src = { at: cues.length, block: line, start, end, text: shown }
    leads.push(text.slice(done, m.index))
    done = m.index + line.length
    cues.push({ id: cues.length + 1, start, end, text: shown, src })
  }
  return {
    format,
    cues,
    fields,
    grid: 10,
    badTimes,
    ...(cues.length
      ? around(text, leads, done)
      : { head: text.slice(0, inside), leads: [], tail: text.slice(inside) }),
  }
}

const SSA_HEAD = [
  '[Script Info]',
  'ScriptType: v4.00',
  'PlayResX: 1920',
  'PlayResY: 1080',
  '',
  '[V4 Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, TertiaryColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, AlphaLevel, Encoding',
  'Style: Default,Arial,54,16777215,10526880,0,0,0,0,1,3,0,2,54,54,54,0,1',
  '',
  '[Events]',
  'Format: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  '',
].join('\r\n')

export const newAss = (format: 'ass' | 'ssa'): Partial<SubtitleDoc> => ({
  eol: '\r\n',
  head: format === 'ass' ? `${assHeader()}\r\n` : SSA_HEAD,
  tail: '\r\n',
  grid: 10,
  fields: fieldNames(format === 'ass' ? FIELDS : FIELDS.replace('Layer', 'Marked')),
})

/** the cue's line; a new cue takes the style of `near`, the line written before it */
export function assBlock(doc: SubtitleDoc, cue: Cue, near: string | undefined): string {
  const fields = doc.fields!
  const { src } = cue
  const text = cue.text.replace(/\n/g, '\\N')
  if (!src) {
    const style = near && assFields(near, fields)?.[fields.indexOf('style')]
    const value = (name: string) =>
      name === 'start'
        ? assTime(Math.round(cue.start / 10))
        : name === 'end'
          ? assTime(Math.round(cue.end / 10))
          : name === 'text'
            ? text
            : name === 'style'
              ? style || 'Default'
              : name === 'marked'
                ? 'Marked=0'
                : /^(?:layer|margin)/.test(name)
                  ? '0'
                  : ''
    return `Dialogue: ${fields.map(value).join(',')}`
  }
  const parts = assFields(src.block, fields)!
  const put = (name: string, value: string) => {
    const i = fields.indexOf(name)
    parts[i] = parts[i]!.replace(/\S+/, value)
  }
  if (cue.start !== src.start)
    put('start', timeLike(parts[fields.indexOf('start')]!, cue.start, true))
  if (cue.end !== src.end) put('end', timeLike(parts[fields.indexOf('end')]!, cue.end, true))
  if (cue.text !== src.text) parts[parts.length - 1] = text
  return src.block.slice(0, src.block.indexOf(':') + 1) + parts.join(',')
}
