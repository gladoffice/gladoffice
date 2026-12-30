// SPDX-License-Identifier: Apache-2.0
// Edits and checks of a subtitle document (docs/spec/subtitles.md, 6 and 7).
import { describe, expect, it } from 'vitest'
import { readDocument, writeDocument, type SubtitleDoc } from '../src/document'
import {
  addCue,
  deleteCues,
  findText,
  mergeCues,
  replaceText,
  setCue,
  shift,
  sortCues,
  splitCue,
  stretch,
  sync,
} from '../src/edit'
import { checkDocument } from '../src/check'

const SRT = `1
00:00:01,000 --> 00:00:03,000
First line here
and the second one

2
00:00:04,000 --> 00:00:06,000
<i>Hello there, <b>dear</b> friend</i>

3
00:00:07,000 --> 00:00:08,000
Last
`
const srt = (text = SRT) => readDocument(text, 'srt')
const rows = (doc: SubtitleDoc) => doc.cues.map((c) => [c.start, c.end, c.text])
const code = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    return (error as { code?: string }).code
  }
  return undefined
}

describe('edits', () => {
  it('sets times and text on the format grid, and nothing changed is the same document', () => {
    const doc = srt()
    expect(setCue(doc, 1, { start: 1000 })).toBe(doc)
    expect(rows(setCue(doc, 3, { end: 8100.4, text: 'New\n\nlast ' }))[2]).toEqual([
      7000,
      8100,
      'New\nlast',
    ])
    const ass = readDocument(
      '[Events]\nFormat: Start, End, Text\nDialogue: 0:00:01.00,0:00:02.00,A\n',
      'ass',
    )
    expect(setCue(ass, 1, { start: 1016 }).cues[0]!.start).toBe(1020)
    expect(code(() => setCue(doc, 9, {}))).toBe('noCue')
  })

  it('adds a cue by its time or after another, with an id of its own', () => {
    const added = addCue(srt(), { start: 3200, end: 3800, text: 'Between' })
    expect(added.id).toBe(4)
    expect(added.doc.cues.map((c) => c.id)).toEqual([1, 4, 2, 3])
    expect(writeDocument(added.doc)).toContain('2\n00:00:03,200 --> 00:00:03,800\nBetween\n\n3\n')
    const after = addCue(srt(), { start: 0, end: 500, text: 'x' }, 3)
    expect(after.doc.cues.map((c) => c.id)).toEqual([1, 2, 3, 4])
  })

  it('deletes cues and renumbers', () => {
    expect(writeDocument(deleteCues(srt(), [1, 2]))).toBe(
      '1\n00:00:07,000 --> 00:00:08,000\nLast\n',
    )
  })

  it('splits at the line break, the time in proportion to the text', () => {
    const { doc, id } = splitCue(srt(), 1)
    expect(id).toBe(4)
    expect(doc.cues.map((c) => c.id)).toEqual([1, 4, 2, 3])
    const [a, b] = doc.cues
    expect([a!.text, b!.text]).toEqual(['First line here', 'and the second one'])
    expect(a!.end).toBe(b!.start)
    expect(a!.end).toBe(1929)
    expect(b!.end).toBe(3000)
  })

  it('splits at a caret or a time and keeps the tags of both halves whole', () => {
    const doc = srt()
    const at = doc.cues[1]!.text.indexOf('ar</b>')
    const caret = splitCue(doc, 2, { offset: at }).doc
    expect([caret.cues[1]!.text, caret.cues[2]!.text]).toEqual([
      '<i>Hello there, <b>de</b></i>',
      '<i><b>ar</b> friend</i>',
    ])
    const timed = splitCue(doc, 2, { time: 5000 }).doc
    expect([timed.cues[1]!.text, timed.cues[2]!.text]).toEqual([
      '<i>Hello there,</i>',
      '<i><b>dear</b> friend</i>',
    ])
    expect(timed.cues[1]!.end).toBe(5000)
    expect(code(() => splitCue(doc, 2, { time: 6000 }))).toBe('outside')
    // Chinese has no spaces: between words
    const zh = splitCue(srt('1\n00:00:01,000 --> 00:00:03,000\n今天天气很好\n'), 1).doc
    expect(zh.cues.map((c) => c.text)).toEqual(['今天', '天气很好'])
  })

  it('splits an ASS line with its style and the overrides that still hold', () => {
    const ass = readDocument(
      '[Events]\nFormat: Layer, Start, End, Style, Name, Text\nDialogue: 1,0:00:01.00,0:00:03.00,Sign,Ann,{\\an8\\k20}One {\\i1\\k30}two\\Nthree\n',
      'ass',
    )
    const text = writeDocument(splitCue(ass, 1).doc)
    expect(text).toContain('Sign,Ann,{\\an8\\k20}One {\\i1\\k30}two\n')
    expect(text).toContain('Sign,Ann,{\\an8\\i1}three')
  })

  it('merges neighbours into the first', () => {
    const doc = mergeCues(srt(), [3, 2])
    expect(rows(doc)[1]).toEqual([4000, 8000, '<i>Hello there, <b>dear</b> friend</i>\nLast'])
    expect(doc.cues[1]!.id).toBe(2)
    expect(code(() => mergeCues(srt(), [1, 3]))).toBe('notNeighbours')
    expect(code(() => mergeCues(srt(), [1]))).toBe('notNeighbours')
    const lrc = readDocument('[00:01.00]One\n[00:02.00]two\n', 'lrc')
    expect(mergeCues(lrc, [1, 2]).cues[0]!.text).toBe('One two')
  })

  it('shifts all or some cues, word times too, and never before zero', () => {
    expect(rows(shift(srt(), undefined, 500)).map((r) => r[0])).toEqual([1500, 4500, 7500])
    expect(rows(shift(srt(), [2, 3], -1000)).map((r) => r[0])).toEqual([1000, 3000, 6000])
    expect(code(() => shift(srt(), undefined, -1001))).toBe('beforeZero')
    const vtt = readDocument(
      'WEBVTT\n\n00:01.000 --> 00:02.000\n<00:01.000>One <00:01.500>two\n',
      'vtt',
    )
    expect(writeDocument(shift(vtt, undefined, 250))).toBe(
      'WEBVTT\n\n00:01.250 --> 00:02.250\n<00:01.250>One <00:01.750>two\n',
    )
  })

  it('an LRC offset leaves no cue late and refuses no change of speed', () => {
    const late =
      '[ti:x]\n[offset:-2000]\n[00:00.00]<00:00.50>One\n[00:01.00][00:07.00]Two\n[00:03.00]\n[00:05.00]Three\n'
    const doc = readDocument(late, 'lrc')
    const moved = shift(doc, undefined, -1500)
    const again = readDocument(writeDocument(moved), 'lrc')
    expect(rows(again)).toEqual(rows(moved))
    expect(writeDocument(moved)).toBe(
      '[ti:x]\n[offset:0]\n[00:00.50]<00:01.00>One\n[00:01.50]Two\n[00:03.50]\n[00:05.50]Three\n[00:07.50]Two\n',
    )
    // while there is room the offset stays, and so do the other lines
    expect(writeDocument(shift(doc, [1], -0))).toBe(late)
    expect(writeDocument(shift(doc, undefined, 500))).toContain('[offset:-2000]')
    // a time typed for one cue, and a new cue, need the same room
    const set = writeDocument(setCue(doc, 1, { start: 1000 }))
    expect(set).toBe(
      late
        .replace('-2000', '0')
        .replace('[00:00.00]<00:00.50>', '[00:01.00]<00:02.50>')
        .replace('[00:01.00][00:07.00]', '[00:03.00][00:09.00]')
        .replace('Two\n[00:03.00]\n[00:05.00]', 'Two\n[00:05.00]\n[00:07.00]'),
    )
    const added = addCue(doc, { start: 500, end: 1500, text: 'Zero' }).doc
    expect(rows(readDocument(writeDocument(added), 'lrc'))[0]).toEqual([500, 1500, 'Zero'])
    expect(code(() => shift(doc, undefined, -2001))).toBe('beforeZero')
    // a text changed with the time: its word times move as the other lines' do
    const both = setCue(doc, 1, { start: 1000, text: '<00:00.50>New' })
    expect(both.cues[0]!.text).toBe('<00:02.50>New')

    // a last line cut short by the offset keeps the length shown, and so does one whose end
    // is in a line of several empty stamps
    for (const [text, by] of [
      ['[offset:3000]\n[00:01]A\n', 1000],
      ['[00:01.00]A\n[00:03.00][00:09.00]\n', -500],
    ] as const) {
      const last = readDocument(text, 'lrc')
      expect(writeDocument(last)).toBe(text)
      const moved = shift(last, undefined, by)
      expect(rows(readDocument(writeDocument(moved), 'lrc'))).toEqual(rows(moved))
    }

    const early = readDocument('[offset:3000]\n[00:01.00]<00:01.00>One\n[00:05.00]Two\n', 'lrc')
    expect(rows(stretch(early, undefined, 2)).map((r) => r.slice(0, 2))).toEqual([
      [0, 4000],
      [4000, 14000],
    ])
  })

  it('stretches for another frame rate and syncs at two points', () => {
    expect(rows(stretch(srt(), undefined, 25 / 24)).map((r) => r[0])).toEqual([1042, 4167, 7292])
    const synced = sync(srt(), undefined, [
      { from: 1000, to: 2000 },
      { from: 7000, to: 14000 },
    ])
    expect(rows(synced).map((r) => [r[0], r[1]])).toEqual([
      [2000, 6000],
      [8000, 12000],
      [14000, 16000],
    ])
    const back = [
      { from: 1000, to: 5000 },
      { from: 7000, to: 4000 },
    ] as const
    expect(code(() => sync(srt(), undefined, back))).toBe('badPoints')
  })

  it('finds the cues whose text has it outside markup', () => {
    const doc = readDocument(
      '1\n00:00:01,000 --> 00:00:02,000\n<i>One</i>\n\n2\n00:00:03,000 --> 00:00:04,000\ni\n',
      'srt',
    )
    expect(findText(doc, 'ONE')).toEqual([1])
    expect(findText(doc, 'i')).toEqual([2])
    expect(findText(doc, 'I', { matchCase: true })).toEqual([])
    expect(findText(doc, '^o', { regex: true })).toEqual([1])
    expect(findText(doc, '')).toEqual([])
  })

  it('finds text with signs a pattern reads', () => {
    const doc = srt('1\n00:00:01,000 --> 00:00:03,000\nwell-known (a/b) $5.0 [x] {y} \\ ^|*+?\n')
    for (const find of ['well-known', '(a/b)', '$5.0', '[x]', '{y}', '\\', '^|*+?'])
      expect(findText(doc, find), find).toEqual([1])
  })

  it('replaces outside markup only', () => {
    const doc = srt('1\n00:00:01,000 --> 00:00:03,000\n<b>b or B</b> and i\n')
    const plain = replaceText(doc, 'b', 'c')
    expect([plain.count, plain.doc.cues[0]!.text]).toEqual([2, '<b>c or c</b> and i'])
    expect(replaceText(doc, 'b', 'c', { matchCase: true }).count).toBe(1)
    const regex = replaceText(doc, '(\\w) or (\\w)', '$2 or $1', { regex: true })
    expect(regex.doc.cues[0]!.text).toBe('<b>B or b</b> and i')
    expect(replaceText(doc, '$&', 'x').doc).toBe(doc)
    expect(code(() => replaceText(doc, '(', 'x', { regex: true }))).toBe('badPattern')
  })

  it('sorts by start, stable', () => {
    const mixed = shift(srt(), [1], 9000)
    expect(sortCues(mixed).cues.map((c) => c.id)).toEqual([2, 3, 1])
    const sorted = srt()
    expect(sortCues(sorted)).toBe(sorted)
  })
})

describe('checks', () => {
  const found = (doc: SubtitleDoc, limits = {}) =>
    checkDocument(doc, limits).map((issue) => `${issue.cue} ${issue.code}`)

  it('a good file has none', () => {
    expect(found(srt())).toEqual([])
  })

  it('finds times that cannot be, overlaps, flashes and cues out of order', () => {
    const doc = srt(`1
00:00:05,000 --> 00:00:04,000
Backwards

2
00:00:06,000 --> 00:00:08,000
One two

3
00:00:07,500 --> 00:00:09,000
Three

4
00:00:09,040 --> 00:00:11,000
Four

5
00:00:01,000 --> 00:00:03,000
Early

6
00:00:12,000 --> 00:00:13,000
<i></i>
`)
    expect(found(doc)).toEqual(['1 times', '2 overlap', '3 gap', '5 order', '6 empty'])
  })

  it('reads speed and line length by script, without markup', () => {
    const doc = srt(`1
00:00:01,000 --> 00:00:02,000
<font color="#ffffff">twenty-one characters</font>

2
00:00:03,000 --> 00:00:04,000
十二个汉字一秒钟太快了吧

3
00:00:05,000 --> 00:00:09,000
A line of more than forty-two characters is long

4
00:00:10,000 --> 00:00:14,000
这一行字幕的长度超过了二十个汉字所以应该提醒
`)
    expect(found(doc)).toEqual(['1 speed', '2 speed', '3 line', '4 line'])
    expect(checkDocument(doc)[0]).toMatchObject({ value: 21, limit: 20 })
    expect(found(doc, { speed: 30, speedCjk: 30, line: 60, lineCjk: 60 })).toEqual([])
  })

  it('ASS lines overlap only within a style, and may stand in any order', () => {
    const ass = readDocument(
      `[Events]
Format: Start, End, Style, Text
Dialogue: 0:00:05.00,0:00:07.00,Main,One
Dialogue: 0:00:05.00,0:00:09.00,Sign,A sign
Dialogue: 0:00:06.00,0:00:08.00,Main,Two
Dialogue: 0:00:01.00,0:00:02.00,Main,Early
`,
      'ass',
    )
    expect(found(ass)).toEqual(['1 overlap'])
  })
})
