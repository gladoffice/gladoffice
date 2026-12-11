// SPDX-License-Identifier: Apache-2.0
// The plausibility check of scores read from prints (docs/spec/music-library.md, AI-transcribed pieces).
import { describe, expect, it } from 'vitest'
import { importMusicXml, serialize } from '@gladoffice/music-core'
import { plausibility, type Rule } from '../scripts/plausibility'

const ATTRS = (fifths: number, time: string, staves: number) =>
  `<attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key><time><beats>${time.split('/')[0]}</beats><beat-type>${time.split('/')[1]}</beat-type></time>${staves > 1 ? `<staves>${staves}</staves>` : ''}</attributes>`

/** Parts of bars of `<note>` bodies, divisions 1; `program` is the first part's GM program. */
const score = (
  parts: string[][],
  { fifths = 0, time = '4/4', staves = 1, program = 1, implicitFirst = false } = {},
) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list>${parts
    .map(
      (_, i) =>
        `<score-part id="P${i + 1}"><part-name>Part ${i + 1}</part-name><midi-instrument id="P${i + 1}-I1"><midi-program>${i === 0 ? program : 1}</midi-program></midi-instrument></score-part>`,
    )
    .join('')}</part-list>${parts
    .map(
      (bars, i) =>
        `<part id="P${i + 1}">${bars
          .map(
            (body, b) =>
              `<measure number="${b + (implicitFirst ? 0 : 1)}"${b === 0 && implicitFirst ? ' implicit="yes"' : ''}>${b === 0 ? ATTRS(fifths, time, staves) : ''}${body}</measure>`,
          )
          .join('')}</part>`,
    )
    .join('')}</score-partwise>`

const n = (
  step: string,
  beats = 1,
  octave = 4,
  { alter = 0, sign = '', extra = '', chord = false, staff = 0, voice = 1 } = {},
) =>
  `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch><duration>${beats}</duration><voice>${voice}</voice>${sign ? `<accidental>${sign}</accidental>` : ''}${staff ? `<staff>${staff}</staff>` : ''}${extra}</note>`
const rest = (beats = 1, staff = 0) =>
  `<note><rest/><duration>${beats}</duration>${staff ? `<staff>${staff}</staff>` : ''}</note>`
const scale = n('C') + n('D') + n('E') + n('F')

const check = (xml: string) => plausibility(new TextEncoder().encode(xml), 'piece.musicxml')
const rules = async (xml: string) =>
  (await check(xml)).bars.flatMap((b) => b.reasons.map((r) => `${b.bar} ${r.rule} ${r.weight}`))

describe('plausibility', () => {
  it('a plain score has no flagged bar', async () => {
    const result = await check(score([[scale, n('G', 4)]]))
    expect(result.bars).toEqual([])
    expect(result.parts).toEqual([{ id: 'P1', name: 'Part 1', bars: 2 }])
  })

  it('flags a bar whose length is not its time signature, but not a pickup or the bar completing it', async () => {
    expect(await rules(score([[n('C'), scale, n('C') + n('D') + n('E'), n('C', 3)]]))).toEqual([
      '3 bar-length high',
    ])
    expect(await rules(score([[scale, scale + n('G'), scale]]))).toEqual(['2 bar-length high'])
    // a second voice that stops short of the bar
    const short = `${scale}<backup><duration>4</duration></backup>${n('C', 2, 3, { voice: 2 })}`
    expect(await rules(score([[short]]))).toEqual(['1 voice-length low'])
    expect(await rules(score([[n('C', 2), scale]], { implicitFirst: true }))).toEqual([])
  })

  it('flags an accidental that contradicts the key or the same note earlier in the bar', async () => {
    // G major: F with no sign is F sharp (the score writes its signs: the C sharp's)
    expect(
      await rules(score([[n('F', 2) + n('C', 2, 5, { alter: 1, sign: 'sharp' })]], { fifths: 1 })),
    ).toEqual(['1 accidental-key high'])
    // signs written only now and then (on fewer off-key notes than lack one) say nothing
    expect(
      await rules(
        score([[n('F', 1) + n('F', 1, 5) + n('C', 2, 5, { alter: 1, sign: 'sharp' })]], {
          fifths: 1,
        }),
      ),
    ).toEqual([])
    // a score that writes no sign at all leaves nothing to compare
    expect(await rules(score([[n('F', 4)]], { fifths: 1 }))).toEqual([])
    expect(
      await rules(
        score([[n('F', 2, 4, { alter: 1 }) + n('F', 2, 4, { sign: 'natural' })]], { fifths: 1 }),
      ),
    ).toEqual([])
    expect(
      await rules(
        score([[n('F', 1, 4, { alter: 1, sign: 'sharp' }) + n('F', 1) + n('G', 2)]], { fifths: 0 }),
      ),
    ).toEqual(['1 accidental-key high'])
    expect(await rules(score([[n('B', 4, 4, { alter: -1, sign: 'sharp' })]]))).toEqual([
      '1 accidental-sign high',
    ])
    expect(
      await rules(
        score([[n('F', 4, 4, { sign: 'natural' }) + n('F', 4, 4, { alter: 1, chord: true })]]),
      ),
    ).toContain('1 accidental-clash high')
  })

  it('flags a tie between different pitches', async () => {
    const tie = (type: string) => `<tie type="${type}"/>`
    expect(
      await rules(
        score([
          [
            n('C') + n('D') + n('E') + n('F', 1, 4, { extra: tie('start') }),
            n('G', 4, 4, { extra: tie('stop') }),
          ],
        ]),
      ),
    ).toEqual(['1 tie-pitch high'])
    expect(
      await rules(
        score([
          [
            n('C') + n('D') + n('E') + n('F', 1, 4, { extra: tie('start') }),
            n('F', 4, 4, { extra: tie('stop') }),
          ],
        ]),
      ),
    ).toEqual([])
  })

  it('flags a note an octave and a half away from both neighbours, and a lone leap only lightly', async () => {
    expect(await rules(score([[n('C') + n('D', 1, 6) + n('E') + n('F')]]))).toEqual([
      '1 octave-outlier high',
    ])
    expect(await rules(score([[n('C') + n('D') + n('E') + n('G', 1, 6)]]))).toEqual([
      '1 octave-jump low',
    ])
    // after a rest the line starts again
    expect(await rules(score([[n('C') + rest() + n('G', 1, 6) + n('F', 1, 6)]]))).toEqual([])
  })

  it('flags parts with different bar counts and a staff left empty', async () => {
    expect(await rules(score([[scale, scale], [scale]]))).toContain('1 bar-count high')
    const twoStaves =
      n('C', 4, 5, { staff: 1 }) +
      '<backup><duration>4</duration></backup>' +
      n('C', 4, 3, { staff: 2, voice: 5 })
    expect(await rules(score([[twoStaves, n('C', 4, 5, { staff: 1 })]], { staves: 2 }))).toEqual([
      '2 staff-empty high',
    ])
  })

  it("flags a note outside the instrument's standard range", async () => {
    // a violin (GM 41) cannot play C3
    expect(await rules(score([[n('C', 4, 3)]], { program: 41 }))).toEqual(['1 range high'])
  })

  it('flags a minor second against a held note on a strong beat, with low weight', async () => {
    const held = n('C', 4, 4, { voice: 1 }) + '<backup><duration>4</duration></backup>'
    const melody = n('E', 2, 5, { voice: 2 }) + n('C', 2, 5, { alter: 1, sign: 'sharp', voice: 2 })
    expect(await rules(score([[held + melody]]))).toEqual(['1 minor-second low'])
  })

  it('checks a .gladmusic score through its MusicXML', async () => {
    const { doc } = await importMusicXml(score([[n('C') + n('D', 1, 6) + n('E') + n('F')]]))
    const result = await plausibility(serialize(doc), 'piece.gladmusic')
    expect(result.bars.flatMap((b) => b.reasons.map((r) => r.rule as Rule))).toEqual([
      'octave-outlier',
    ])
  })
})
