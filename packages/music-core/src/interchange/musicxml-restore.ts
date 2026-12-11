// SPDX-License-Identifier: Apache-2.0
/**
 * A keyboard work an encoding put on another instrument's staves, given back its keyboard
 * (docs/spec/music/interchange.md, Harmless deviations): the part's instrument changes in the
 * MusicXML itself, its notes do not, and the change is reported for the harmless-deviation rule.
 */
import { escapeMarkup as x } from '@gladoffice/platform/escape'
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
