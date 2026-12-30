// SPDX-License-Identifier: Apache-2.0
// Cues put back between the file's own text (docs/spec/subtitles.md, 2).
import type { SubtitleDoc } from './model'

/** a file's text as what is before its first cue, between its cues and after the last one */
export const around = (text: string, leads: readonly string[], done: number) =>
  leads.length
    ? { head: leads[0]!, leads: ['', ...leads.slice(1)], tail: text.slice(done) }
    : { head: text, leads: [], tail: '' }

/**
 * Writes cues in order, `lines` line ends between two. Cues that follow each other as they do
 * in the file have the file's own text between them, byte for byte; elsewhere only the part of
 * it that says something (a note, a closing `</div>`) is written, always in the file's order,
 * so it survives when the cue after it was deleted or moved.
 */
export function joiner(doc: SubtitleDoc, lines: 1 | 2) {
  const parts = [doc.head]
  // what the last parts end with: enough to count line ends without joining them all
  let end = doc.head.slice(-200)
  let lead = 0
  let last = -1
  const xml = doc.format === 'ttml'
  const indent = xml ? (/[\r\n]([ \t]*)$/.exec(doc.head)?.[1] ?? '      ') : ''
  const add = (text: string) => {
    parts.push(text)
    end = (end + text).slice(-200)
  }
  const gap = (wanted: number = lines) => {
    if (!end) return
    const blank = /(?:(?:\r\n|\n|\r)[ \t]*)*$/.exec(end)![0]
    const has = blank.match(/\r\n|\n|\r/g)?.length ?? 0
    if (has < wanted) add(doc.eol.repeat(wanted - has) + indent)
  }
  const note = (text: string) => {
    if (!text.trim()) return
    if (xml) return add(text)
    gap()
    add(text.replace(/^(?:[ \t]*[\r\n])+|[\r\n]+$/g, ''))
  }
  return {
    /** `at`: the cue's place in the file; none for a new cue */
    put(block: string, at?: number) {
      if (at !== undefined && at === last + 1 && at === lead) add(doc.leads[lead++] ?? '')
      else {
        while (at !== undefined && lead <= at) note(doc.leads[lead++] ?? '')
        gap()
      }
      add(block)
      last = at ?? Number.NaN
    },
    finish(): string {
      while (lead < doc.leads.length) note(doc.leads[lead++]!)
      if (Number.isNaN(last) && !doc.tail) gap(1)
      add(doc.tail)
      return parts.join('')
    },
  }
}
