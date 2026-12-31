// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  readSubtitles,
  wordsToCues,
  writeAss,
  writeSrt,
  writeVtt,
  type SubtitleCue,
} from '../src/cues'
import { convertText } from '../src/document'

const CUES: SubtitleCue[] = [
  { start: 1000, end: 3500, text: 'Hello & welcome' },
  { start: 3500, end: 6250, text: 'Two lines\n<of> text' },
  { start: 3_723_004, end: 3_725_000, text: 'Past an hour' },
]

describe('subtitle files', () => {
  it('SRT and VTT read and write the same cues', () => {
    const srt = writeSrt(CUES)
    expect(srt.startsWith('1\r\n00:00:01,000 --> 00:00:03,500\r\nHello & welcome\r\n')).toBe(true)
    expect(srt).toContain('01:02:03,004 --> 01:02:05,000')
    expect(readSubtitles(srt)).toEqual([CUES[0], { ...CUES[1], text: 'Two lines\n text' }, CUES[2]])
    const vtt = writeVtt(CUES)
    expect(vtt.startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nHello &amp; welcome\n')).toBe(
      true,
    )
    // escaped in VTT, so the text comes back whole
    expect(readSubtitles(vtt)).toEqual(CUES)
    // a blank line inside a cue's text would end it: it is left out
    expect(readSubtitles(writeSrt([{ start: 0, end: 1000, text: 'a\n\nb' }]))).toEqual([
      { start: 0, end: 1000, text: 'a\nb' },
    ])
  })

  it('a subtitle file with a byte-order mark, CRLF and tags reads cleanly', () => {
    const srt =
      '\uFEFF1\r\n00:00:01,5 --> 00:00:02,000\r\n<i>Hello</i> {\\an8}<font color="#ff0000">there</font>\r\n\r\n' +
      '2\r\n00:00:03.000 --> 00:00:04.000 X1:10 X2:20\r\nDot decimals\r\nand two lines\r\n\r\n' +
      '3\r\nbroken --> line\r\nskipped\r\n'
    expect(readSubtitles(srt)).toEqual([
      { start: 1500, end: 2000, text: 'Hello there' },
      { start: 3000, end: 4000, text: 'Dot decimals\nand two lines' },
    ])
    const vtt = [
      '\uFEFFWEBVTT - a title',
      '',
      'NOTE a comment --> not a cue',
      '',
      'STYLE',
      '::cue { color: red }',
      '',
      'intro',
      '00:01.000 --> 00:02.500 align:start line:0',
      '<v Roger><c.loud>Hi</c> <00:01.500>there&nbsp;&#x263A;</v>',
      '',
      '00:00:03.000 --> 00:00:04.000',
      '&lt;b&gt; stays text',
    ].join('\r\n')
    expect(readSubtitles(vtt)).toEqual([
      { start: 1000, end: 2500, text: 'Hi there\u00a0\u263a' },
      { start: 3000, end: 4000, text: '<b> stays text' },
    ])
  })

  it('with basic tags, <i>, <b> and <u> stay and the text around them is escaped', () => {
    const srt =
      '1\r\n00:00:01,000 --> 00:00:02,500\r\n<I class="x">Tom</I> &amp; <font color="red">AT&T</font> {\\an8}<u.loud>a < b</u>\r\n'
    const cues = readSubtitles(srt, { basicTags: true })
    expect(cues).toEqual([
      { start: 1000, end: 2500, text: '<i>Tom</i> &amp; AT&amp;T <u>a &lt; b</u>' },
    ])
    expect(writeVtt(cues, { basicTags: true })).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n<i>Tom</i> &amp; AT&amp;T <u>a &lt; b</u>\n',
    )
    expect(writeSrt(cues, { basicTags: true, lineEnd: '\n' })).toBe(
      '1\n00:00:01,000 --> 00:00:02,500\n<i>Tom</i> & AT&T <u>a < b</u>\n',
    )
    // an escaped tag is text, not a tag
    expect(
      readSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000\n&lt;b&gt; text\n', { basicTags: true }),
    ).toEqual([{ start: 1000, end: 2000, text: '&lt;b&gt; text' }])
  })

  it('SRT to WebVTT and back keep basic tags and write LF', () => {
    const srt =
      '1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> <font color="red">there</font>\r\n\r\n' +
      '2\r\n00:00:03,000 --> 00:00:04,000\r\nTwo\r\nlines\r\n'
    const vtt = convertText(srt, 'srt', 'vtt').text
    expect(vtt).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n<i>Hello</i> there\n\n00:00:03.000 --> 00:00:04.000\nTwo\nlines\n',
    )
    expect(convertText(vtt, 'vtt', 'srt').text).toBe(
      '1\n00:00:01,000 --> 00:00:02,500\n<i>Hello</i> there\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo\nlines\n',
    )
    expect(convertText('', 'srt', 'vtt').text).toBe('WEBVTT\n\n')
    expect(convertText('WEBVTT\n', 'vtt', 'srt').text).toBe('')
  })

  it('writes an ASS file with a karaoke tag per word', () => {
    const ass = writeAss(
      [
        {
          start: 1000,
          end: 2500,
          text: 'Hello world.',
          words: [
            { t0: 1100, t1: 1500, text: 'Hello' },
            { t0: 1600, t1: 2200, text: 'world.' },
          ],
        },
        { start: 3000, end: 4000, text: 'Plain {x}\nline' },
      ],
      { width: 1280, height: 720 },
    )
    expect(ass).toContain('PlayResX: 1280\r\nPlayResY: 720')
    const lines = ass.split('\r\n').filter((l) => l.startsWith('Dialogue:'))
    // a gap before the first word, then each word's length, in centiseconds
    expect(lines[0]).toBe(
      'Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\k10}{\\k40}Hello{\\k10} {\\k60}world.',
    )
    // no override block from the text; a line break as \N
    expect(lines[1]).toBe('Dialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,Plain (x)\\Nline')
    // Chinese words are not spaced
    const zh = writeAss([
      {
        start: 0,
        end: 1000,
        text: '',
        words: [
          { t0: 0, t1: 500, text: '你好' },
          { t0: 500, t1: 1000, text: '世界' },
        ],
      },
    ])
    expect(zh).toContain(',,{\\k50}你好{\\k50}世界')
  })

  it("karaoke tags keep the cue's own text: its punctuation, spaces and line breaks", () => {
    const line = (text: string, ...words: [number, number, string][]) => {
      const timed = words.map(([t0, t1, word]) => ({ t0, t1, text: word }))
      const ass = writeAss([{ start: 0, end: 2000, text, words: timed }])
      return ass
        .split('\r\n')
        .find((l) => l.startsWith('Dialogue:'))!
        .split(',,0,0,0,,')[1]
    }
    // a mark belongs to the word it touches; a break stands in the gap between two words
    expect(
      line('“Hello,\n(dear) world!', [0, 500, 'Hello'], [600, 900, 'dear'], [900, 1500, 'world']),
    ).toBe('{\\k50}“Hello,{\\k10}\\N{\\k30}(dear) {\\k60}world!')
    expect(line('你好，世界。', [0, 500, '你好'], [500, 1000, '世界'])).toBe(
      '{\\k50}你好，{\\k50}世界。',
    )
    // the words are found by their letters, as the captions colour them
    expect(line('Don’t,\ngo!', [0, 500, 'Dont'], [500, 1000, 'go'])).toBe(
      '{\\k50}Don’t,\\N{\\k50}go!',
    )
    // words that do not spell the text stand by themselves
    expect(line('Can go', [0, 500, 'Could'], [500, 1000, 'go'])).toBe('{\\k50}Could {\\k50}go')
  })

  it('ASS times round to centiseconds and never overlap', () => {
    const ass = writeAss([
      { start: 1004, end: 2006, text: 'a' },
      { start: 2003, end: 3333, text: 'b' },
    ])
    const lines = ass.split('\r\n').filter((l) => l.startsWith('Dialogue:'))
    expect(lines[0]).toContain('0:00:01.00,0:00:02.00,')
    expect(lines[1]).toContain('0:00:02.00,0:00:03.33,')
    // a word past its cue's end stops there
    const late = writeAss([
      { start: 0, end: 300, text: 'x', words: [{ t0: 0, t1: 900, text: 'x' }] },
    ])
    expect(late).toContain(',,{\\k30}x')
  })

  it('groups word times into cues at sentence ends, cut at clause marks when long', () => {
    const timed = (text: string, step = 0.5) =>
      text.split(' ').map((t, i) => ({ t0: i * step, t1: i * step + 0.4, text: t }))
    const cues = wordsToCues(timed('Hello there. How are you?'), 'en', 1000)
    expect(cues.map((c) => c.text)).toEqual(['Hello there.', 'How are you?'])
    expect(cues[0]).toMatchObject({ start: 1000, end: 1900 })
    expect(cues[0]!.words).toEqual([
      { t0: 1000, t1: 1400, text: 'Hello' },
      { t0: 1500, t1: 1900, text: 'there.' },
    ])
    const long = wordsToCues(
      timed('One two three four, five six seven eight nine ten eleven twelve.'),
      'en',
    )
    expect(long[0]!.text).toBe('One two three four,')
    for (const cue of long) expect(cue.text.length).toBeLessThanOrEqual(42)
    const zh = wordsToCues(
      [
        '今天',
        '天气',
        '很好',
        '我们',
        '一起',
        '去',
        '公园',
        '散步',
        '然后',
        '回家',
        '吃饭',
        '看书。',
      ].map((text, i) => ({ t0: i * 0.3, t1: i * 0.3 + 0.3, text })),
      'zh',
    )
    for (const cue of zh) expect([...cue.text].length).toBeLessThanOrEqual(20)
    expect(zh[0]!.text.startsWith('今天天气很好')).toBe(true)
    // every cue at least 200 ms
    for (const cue of wordsToCues(
      [
        { t0: 0, t1: 0.05, text: 'Hi.' },
        { t0: 0.1, t1: 0.15, text: 'Yo.' },
      ],
      'en',
    ))
      expect(cue.end - cue.start).toBeGreaterThanOrEqual(200)
  })

  it('cues from speech never overlap and their words keep the caption word rules', () => {
    const cues = wordsToCues(
      [
        { t0: 0, t1: 0.05, text: 'Hi.' },
        { t0: 0.1, t1: 0.15, text: 'Yo.' },
        // a word without frames (all its tokens last zero) and one over its neighbour
        { t0: 0.4, t1: 0.4, text: 'a' },
        { t0: 0.4, t1: 0.7, text: 'big' },
        { t0: 0.65, t1: 1.0, text: 'day.' },
      ],
      'en',
      250,
    )
    expect(cues.map((c) => c.text).join(' ')).toBe('Hi. Yo. a big day.')
    cues.forEach((cue, i) => {
      expect(cue.end - cue.start).toBeGreaterThanOrEqual(200)
      if (cues[i + 1]) expect(cue.end).toBeLessThanOrEqual(cues[i + 1]!.start)
      let last = cue.start
      for (const w of cue.words) {
        expect(w.t1).toBeGreaterThan(w.t0)
        expect(w.t0).toBeGreaterThanOrEqual(last)
        last = w.t1
      }
      expect(last).toBeLessThanOrEqual(cue.end)
      expect(
        cue.words
          .map((w) => w.text)
          .join('')
          .replace(/[\s\p{P}]/gu, ''),
      ).toBe(cue.text.replace(/[\s\p{P}]/gu, ''))
    })
  })
})
