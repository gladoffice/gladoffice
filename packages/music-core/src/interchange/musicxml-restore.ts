// SPDX-License-Identifier: Apache-2.0
/**
 * A keyboard work an encoding put on another instrument's staves, given back its keyboard
 * (docs/spec/music/interchange.md, Harmless deviations): the part's instrument changes in the
 * MusicXML itself, its notes do not, and the change is reported for the harmless-deviation rule.
 * Also a sung part marked as a voice before a library import leaves out its words.
 */
import { escapeMarkup as x } from '@gladoffice/platform/escape'
import { presetForPart, sungWord } from './musicxml-parts'
import { child, children, descendants, readXml, value } from './musicxml-xml'
import type { InterchangeNote } from './report'

const KEYBOARDS = {
  harpsichord: ['Harpsichord', 7],
  piano: ['Piano', 1],
  organ: ['Organ', 20],
} as const
export type Keyboard = keyof typeof KEYBOARDS

/** The MusicXML with part `partId` played on `to`, and the deviation that records it. */
export function restoreInstrument(
  text: string,
  partId: string,
  to: Keyboard,
): { text: string; note: InterchangeNote } {
  const open = text.search(new RegExp(`<score-part\\s+id="${partId}"`))
  const close = text.indexOf('</score-part>', open)
  if (open < 0 || close < 0) throw new Error(`No score-part ${partId}`)
  const [name, program] = KEYBOARDS[to]
  const part = text.slice(open, close)
  const from =
    /<instrument-name>([^<]*)<\/instrument-name>/.exec(part)?.[1] ??
    /<part-name[^>]*>([^<]*)<\/part-name>/.exec(part)?.[1] ??
    ''
  let next = part
    .replace(/<part-name([^>]*)>[^<]*<\/part-name>/, `<part-name$1>${x(name)}</part-name>`)
    .replace(
      /<part-abbreviation([^>]*)>[^<]*<\/part-abbreviation>/,
      `<part-abbreviation$1>${x(name)}</part-abbreviation>`,
    )
    .replace(/<midi-program>\d+<\/midi-program>/g, `<midi-program>${program}</midi-program>`)
  // our own preset name as the instrument name is what the importer reads first
  next = /<instrument-name>/.test(next)
    ? next.replace(
        /<instrument-name>[^<]*<\/instrument-name>/g,
        `<instrument-name>${to}</instrument-name>`,
      )
    : next.replace(
        /<\/part-name>/,
        `</part-name><score-instrument id="${partId}-I1"><instrument-name>${to}</instrument-name></score-instrument>`,
      )
  return {
    text: text.slice(0, open) + next + text.slice(close),
    note: {
      kind: 'approximated',
      part: partId,
      what: `instrument restored to the original: ${from.trim().toLowerCase() || 'unnamed'} → ${to}`,
    },
  }
}

const VOICE_SOUND = '<instrument-sound>voice.vocals</instrument-sound>'

// instrument-sound follows instrument-name and instrument-abbreviation (MusicXML's order)
const voiced = (instrument: string) =>
  /<instrument-sound>[^<]*<\/instrument-sound>/.test(instrument)
    ? instrument.replace(/<instrument-sound>[^<]*<\/instrument-sound>/, VOICE_SOUND)
    : /<\/instrument-abbreviation>/.test(instrument)
      ? instrument.replace(/<\/instrument-abbreviation>/, `$&${VOICE_SOUND}`)
      : instrument.replace(/<\/instrument-name>/, `$&${VOICE_SOUND}`)

/**
 * The MusicXML with every part the importer sings by its name and words marked as a voice
 * (`voice.vocals`), so it stays one when its words are left out (docs/spec/music-library.md,
 * Song texts), and the ids of the parts so marked.
 */
export function markSungParts(text: string): { text: string; parts: string[] } {
  const root = readXml(text)
  const parts: string[] = []
  for (const def of children(child(root, 'part-list'), 'score-part')) {
    const id = def.attrs.id ?? ''
    const part = children(root, 'part').find((p) => p.attrs.id === id)
    if (value(child(def, 'score-instrument'), 'instrument-sound').startsWith('voice.')) continue
    const words = !!part && descendants(part, 'note').some(sungWord)
    if (presetForPart(def, words) !== 'choir') continue
    const open = text.search(new RegExp(`<score-part\\b[^>]*\\bid=["']${id}["']`))
    const close = text.indexOf('</score-part>', open)
    if (open < 0 || close < 0) continue
    const region = text.slice(open, close)
    // the importer reads the part's first score-instrument
    const first = /<score-instrument\b[\s\S]*?<\/score-instrument>/.exec(region)
    const marked = first
      ? region.slice(0, first.index) +
        voiced(first[0]) +
        region.slice(first.index + first[0].length)
      : region.replace(
          /(<player|<midi-device|<midi-instrument|$)/,
          `<score-instrument id="${id}-I1"><instrument-name>Voice</instrument-name>${VOICE_SOUND}</score-instrument>$1`,
        )
    text = text.slice(0, open) + marked + text.slice(close)
    parts.push(id)
  }
  return { text, parts }
}
