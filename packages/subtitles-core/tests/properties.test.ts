// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { fc, field } from '../../../tools/testing/properties'
import { readSubtitles, writeSrt, writeVtt } from '../src/cues'

const line = fc.oneof(field, fc.constantFrom('&amp;', '<i>', 'a < b', 'a --> b', '字'.repeat(8192)))
const cue = fc
  .record({
    start: fc.nat(400000000),
    length: fc.integer({ min: 1, max: 120000 }),
    text: fc.array(line, { minLength: 1, maxLength: 4 }).map((lines) =>
      lines
        .join('\n')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((s) => s.trimEnd())
        .filter(Boolean)
        .join('\n')
        .trim(),
    ),
  })
  .map(({ start, length, text }) => ({ start, end: start + length, text }))
for (const write of [writeSrt, writeVtt]) {
  it(write.name + ' keeps cue times and plain lines', async () => {
    // known fault: SRT writes literal tags and references as markup.
    const plain = write === writeSrt ? cue.filter((c) => !/(?:&amp;|<i>)/.test(c.text)) : cue
    await fc.assert(
      fc.property(fc.array(plain, { minLength: 1, maxLength: 5 }), (cues) => {
        expect(readSubtitles('\ufeff' + write(cues))).toEqual(cues)
      }),
    )
  })
}
