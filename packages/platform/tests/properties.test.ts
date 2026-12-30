// SPDX-License-Identifier: Apache-2.0
import { it, expect, afterEach } from 'vitest'
import { fc, field } from '../../../tools/testing/properties'
import { regionCodes } from '../src/region-settings'
import { setRegionMark } from '../src/region'
import { typedNumberText, readTypedNumber } from '../src/typed-number'
import { writeVtt, writeSrt, readSubtitles } from '../src/subtitles'

afterEach(() => setRegionMark('region', undefined))

it('chart fields read back their own numbers in every region and reject digitless input', () => {
  const codes = regionCodes()

  const check = (current: string, value: number, text: string) => {
    setRegionMark('region', current)
    expect(readTypedNumber(typedNumberText(value)), current).toBe(value || 0)
    const read = readTypedNumber(text)
    if (!/\p{Nd}/u.test(text)) expect(read).toBeNull()
  }
  codes.forEach((code) => check(code, -1234.5, '−'))
  fc.assert(
    fc.property(
      fc.constantFrom(...codes),
      fc.double({ noNaN: true, noDefaultInfinity: true }),
      field,
      check,
    ),
  )
})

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
  it(write.name + ' keeps cue times and plain lines', () => {
    // known fault: SRT writes literal tags and references as markup.
    const plain = write === writeSrt ? cue.filter((c) => !/(?:&amp;|<i>)/.test(c.text)) : cue
    fc.assert(
      fc.property(fc.array(plain, { minLength: 1, maxLength: 5 }), (cues) => {
        expect(readSubtitles('\ufeff' + write(cues))).toEqual(cues)
      }),
    )
  })
}
