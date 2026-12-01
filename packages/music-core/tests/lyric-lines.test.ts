// SPDX-License-Identifier: Apache-2.0
// The lyric lines' languages and translations (owner decision, 2026-12-01; docs/format/gladmusic.md,
// Lyric lines; docs/spec/music/format-ops.md, File format › Lyric lines).
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  exportMusicXml,
  newScore,
  parseMusicFile,
  serializeText,
  type MusicDoc,
} from '../src'
import { gladmusicSchema } from '../src/file-schema'

const LINES = { '1': { lang: 'zh' }, '2': { lang: 'en', translationOf: 1 } }
const withLines = (lines: unknown) => {
  const file = JSON.parse(serializeText(newScore()))
  return JSON.stringify({ ...file, minor: 1, lyricLines: lines })
}
const set = (doc: MusicDoc, lyricLines: unknown) =>
  applyMusicOps(doc, [{ op: 'setMeta', lyricLines }])

describe('lyric lines', () => {
  it('a song without lyricLines reads and writes as before', () => {
    const text = serializeText(newScore())
    expect(JSON.parse(text)).not.toHaveProperty('lyricLines')
    expect(parseMusicFile(text)).not.toHaveProperty('lyricLines')
  })

  it('lyricLines round-trips unchanged and makes the file 2.1', () => {
    const result = set(newScore(), LINES)
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.doc.lyricLines).toEqual(LINES)
    const text = serializeText(result.doc)
    const file = JSON.parse(text)
    expect(file.minor).toBe(1)
    expect(file.lyricLines).toEqual(LINES)
    const read = parseMusicFile(text)
    expect(read).toEqual(result.doc)
    expect(serializeText(read)).toBe(text)
    const validate = new Ajv2020({ strict: true }).compile(gladmusicSchema('https://x/s.json'))
    expect(validate(file)).toBe(true)
    // setMeta with null removes it, and the file is 2.0 again
    const removed = set(result.doc, null)
    if ('failure' in removed) throw new Error(removed.failure.error)
    expect(JSON.parse(serializeText(removed.doc))).not.toHaveProperty('minor')
  })

  it('bad lyricLines refuse the file with their path', () => {
    const refused = (lines: unknown, message: string) =>
      expect(() => parseMusicFile(withLines(lines))).toThrow(message)
    refused({ '9': {} }, 'lyricLines.9: a lyric line is 1 to 8')
    refused({ '01': {} }, 'lyricLines.01: a lyric line is 1 to 8')
    refused(
      { '1': { lang: 'not a tag' } },
      'lyricLines.1.lang: expected a short BCP-47 language tag',
    )
    refused({ '1': { colour: 'red' } }, 'lyricLines.1.colour: unknown field')
    refused(
      { '1': { translationOf: 1 } },
      'lyricLines.1.translationOf: a line is no translation of itself',
    )
    refused(
      { '2': { translationOf: 1 } },
      'lyricLines.2.translationOf: line 1 is not in lyricLines',
    )
    refused(
      { '1': { translationOf: 2 }, '2': { translationOf: 1 } },
      'lyricLines.1.translationOf: translations go round in a circle',
    )
    const file = JSON.parse(withLines(LINES))
    delete file.minor
    expect(() => parseMusicFile(JSON.stringify(file))).toThrow('lyricLines needs "minor": 1')
    const validate = new Ajv2020({ strict: true }).compile(gladmusicSchema('https://x/s.json'))
    expect(validate(file)).toBe(false)
    // the op refuses what the file refuses
    expect('failure' in set(newScore(), { '1': { translationOf: 1 } })).toBe(true)
  })

  it('MusicXML gives each lyric line its language', () => {
    const start = newScore()
    const result = applyMusicOps(start, [
      {
        op: 'setBarNotes',
        section: start.sections[0]!.id,
        bar: 1,
        notes: 'C4/1;lyric=你;lyric2=you',
      },
      { op: 'setMeta', lyricLines: LINES },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const xml = exportMusicXml(result.doc).text
    expect(xml).toContain(
      '<lyric number="1"><syllabic>single</syllabic><text xml:lang="zh">你</text>',
    )
    expect(xml).toContain(
      '<lyric number="2"><syllabic>single</syllabic><text xml:lang="en">you</text>',
    )
  })
})
