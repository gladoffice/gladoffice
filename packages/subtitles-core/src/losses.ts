// SPDX-License-Identifier: Apache-2.0
// What another format would lose of a file beside its cues' markup (docs/spec/subtitles.md, 4).
import { assFields } from './ass'
import { timeLine } from './blocks'
import type { Loss, SubtitleDoc } from './model'

/** everything of the file but its cues */
const rest = (doc: SubtitleDoc) => [doc.head, ...doc.leads, doc.tail].join('\n')

export function documentLosses(doc: SubtitleDoc): Set<Loss> {
  const lost = new Set<Loss>()
  const add = (loss: Loss, found: boolean) => {
    if (found) lost.add(loss)
  }
  const text = rest(doc)
  add('badTimes', doc.badTimes.length > 0)
  const blocks = doc.cues.flatMap(({ src }) => (src ? [src.block] : []))
  const { format } = doc
  if (format === 'srt' || format === 'vtt') {
    for (const block of blocks) {
      const [first = '', second = ''] = block.split(/\r\n|\n|\r/, 2)
      const own = timeLine(first, format)
      const times = own ?? timeLine(second, format)
      add('positions', !!times?.[5]?.trim())
      add('names', format === 'vtt' && !own && !/^\s*\d+\s*$/.test(first))
    }
  }
  if (format === 'vtt') {
    add(
      'metadata',
      !/^WEBVTT[ \t]*(?:[\r\n]+(?:[ \t]*[\r\n]|NOTE|STYLE|REGION|$)|$)/.test(doc.head),
    )
    add('notes', /^NOTE\b/m.test(text))
    add('styles', /^STYLE\b/m.test(text))
    add('positions', /^REGION\b/m.test(text))
  }
  if (format === 'ass' || format === 'ssa') {
    add('styles', /^\s*(?:Style\s*:|\[(?:Fonts|Graphics)\])/im.test(text))
    add(
      'metadata',
      /^\s*(?:Title|Original [\w ]+|Script Updated By|Update Details)\s*:\s*\S/im.test(text),
    )
    add('notes', /^\s*(?:Comment\s*:|;)/im.test(text))
    const at = (name: string) => doc.fields!.indexOf(name)
    const value = (parts: string[] | null, name: string) => parts?.[at(name)]?.trim() ?? ''
    for (const block of blocks) {
      const parts = assFields(block, doc.fields!)
      add('speakers', !!(value(parts, 'name') || value(parts, 'actor')))
      add('effects', !!value(parts, 'effect'))
      for (const name of ['layer', 'marginl', 'marginr', 'marginv'])
        add('positions', Number(value(parts, name)) > 0)
    }
  }
  if (format === 'ttml') {
    add('styles', /<(?:[\w.-]+:)?style\b/.test(text))
    add('positions', /<(?:[\w.-]+:)?region\b/.test(text))
    add('metadata', /<(?:metadata|ttm:)\b|<ttm:|\bxml:lang="[^"]/.test(text))
    add('notes', /<!--/.test(text))
    for (const block of blocks) {
      const tag = /^<[^>]*>/.exec(block)![0]
      add('positions', /\bregion\s*=/.test(tag))
      add('styles', /\bstyle\s*=|\btts:/.test(tag))
      add('speakers', /\bttm:agent\s*=/.test(tag))
    }
  }
  if (format === 'lrc') add('metadata', /^[ \t]*\[(?!offset:)[a-z]+:[^\]]*\S[^\]]*\]/im.test(text))
  return lost
}

/**
 * What the document's own format cannot hold of its cues: an LRC line is one line with a start,
 * and a stamp without text is the end of the line before it.
 */
export function ownLosses(doc: SubtitleDoc): Loss[] {
  if (doc.format !== 'lrc') return []
  const lost: Loss[] = []
  if (doc.cues.some((cue) => !cue.text.trim())) lost.push('emptyCues')
  if (doc.cues.some((cue) => cue.text.includes('\n'))) lost.push('lineBreaks')
  // lines of one start end together there
  const overlap = ({ start, end }: { start: number; end: number }, i: number) => {
    const next = doc.cues[i + 1]
    return next !== undefined && next.start < end && (next.start !== start || next.end !== end)
  }
  if (doc.cues.some(overlap)) lost.push('overlaps')
  return lost
}
