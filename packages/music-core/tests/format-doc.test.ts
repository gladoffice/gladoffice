// SPDX-License-Identifier: Apache-2.0
/**
 * The public format description (docs/format/gladmusic.md) is read by the real reader, so
 * its examples, grammar words and facts cannot drift from the code.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkScore } from '../src/check'
import { parseMusicFile, serializeText } from '../src/file'
import { readEvents, readPattern, writeEvents, writePattern } from '../src/file-text'
import { FILE_SCHEMA } from '../src/file-version'
import { ARTICULATIONS, DYNAMICS, MUSIC_MIME, ORNAMENTS, OTTAVAS } from '../src/model'

const doc = readFileSync(new URL('../../../docs/format/gladmusic.md', import.meta.url), 'utf8')
const fenced = (lang: string) =>
  [...doc.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1]!)
/** the body of the `##`/`###` section under `heading`, up to the next heading */
const section = (heading: string) => doc.split(`${heading}\n`)[1]!.split(/\n#{2,3} /)[0]!

describe('docs/format/gladmusic.md', () => {
  it("every file example opens through the gate, has no check issues and is the writer's own layout", () => {
    const files = fenced('json')
    expect(files.length).toBe(2)
    for (const text of files) {
      const score = parseMusicFile(text)
      expect(checkScore(score)).toEqual([])
      expect(serializeText(score)).toBe(text)
    }
  })

  it("the envelope, track and section tables list the writer's keys in the writer's order", () => {
    const keys = (heading: string) =>
      [...section(heading).matchAll(/^\| `([^`]+)`(?:, `([^`]+)`)? +\|/gm)].flatMap((m) =>
        m.slice(1).filter((k): k is string => k !== undefined),
      )
    /** the keys an object holds, in the table's order and nothing outside it */
    const inOrder = (obj: object, table: string[]) => {
      const at = Object.keys(obj).map((k) => table.indexOf(k))
      expect(at, Object.keys(obj).join()).not.toContain(-1)
      expect(at).toEqual([...at].sort((a, b) => a - b))
    }
    for (const text of fenced('json')) {
      const score = JSON.parse(text)
      inOrder(score, keys('## The envelope'))
      for (const track of score.tracks) inOrder(track, keys('### Tracks'))
      for (const s of score.sections) inOrder(s, keys('### Sections'))
    }
  })

  it('a key the format does not define is refused with its path', () => {
    const score = JSON.parse(fenced('json')[1]!)
    score.sections[1].extra = 1
    expect(() => parseMusicFile(JSON.stringify(score))).toThrow('sections[1].extra: unknown field')
  })

  it('every event example reads and writes back the same string', () => {
    const rows = [...section('### Event examples').matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!)
    expect(rows.length).toBeGreaterThanOrEqual(6)
    for (const line of rows) expect(writeEvents(readEvents(line), 'C major')).toBe(line)
  })

  it('every pattern example reads and writes back the same string', () => {
    const lines = fenced('text')[0]!.trim().split('\n')
    expect(lines[0]).toBe('silent')
    for (const line of lines) expect(writePattern(readPattern(line))).toBe(line)
  })

  it('the grammar names every articulation, dynamic, ornament and ottava the reader knows', () => {
    const grammar = fenced('ebnf')[0]!
    for (const word of [...ARTICULATIONS, ...DYNAMICS, ...ORNAMENTS, ...OTTAVAS])
      expect(grammar, word).toContain(`"${word}"`)
  })

  it('states the media type and schema the code uses', () => {
    expect(doc).toContain(`| Media type    | \`${MUSIC_MIME}\``)
    expect(doc).toContain(`"schema": ${FILE_SCHEMA}`)
  })
})
