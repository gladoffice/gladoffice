// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { readSubtitles, writeSrt, writeVtt, type SubtitleCue } from './subtitles'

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
})
