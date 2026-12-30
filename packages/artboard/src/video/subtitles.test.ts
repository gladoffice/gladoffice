// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { wordsToCues } from '@gladoffice/subtitles-core'
import { fitCues } from './model'
import { besideVideo, captionsFile } from './subtitles'

describe('captionsFile', () => {
  it("writes a document's captions as SRT, VTT or ASS, cues without text left out", () => {
    const doc = {
      captions: {
        cues: [
          { start: 0, end: 500, text: 'a' },
          { start: 600, end: 900, text: '  ' },
        ],
      },
    }
    expect(captionsFile(doc, 'ass')).toContain(
      'Dialogue: 0,0:00:00.00,0:00:00.50,Default,,0,0,0,,a',
    )
    expect(captionsFile(doc, 'ass').match(/^Dialogue:/gm)).toHaveLength(1)
    expect(captionsFile(doc, 'srt')).toBe('1\r\n00:00:00,000 --> 00:00:00,500\r\na\r\n')
    expect(captionsFile(doc, 'vtt')).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:00.500\na\n')
  })
})

it('the subtitle file beside burned-in captions has a name players do not load', () => {
  expect(besideVideo('film', true)).toBe('subtitles-film.srt')
  expect(besideVideo('film', false)).toBe('film.srt')
})

describe('captions from speech', () => {
  it('keep every cue and its word times through fitCues', () => {
    const cues = wordsToCues(
      [
        { t0: 0, t1: 0.05, text: 'Hi.' },
        { t0: 0.1, t1: 0.15, text: 'Yo.' },
        { t0: 0.4, t1: 0.4, text: 'a' },
        { t0: 0.4, t1: 0.7, text: 'big' },
        { t0: 0.65, t1: 1.0, text: 'day.' },
      ],
      'en',
      250,
    )
    const fitted = fitCues(cues.map((c, i) => ({ id: `c${i}`, ...c })))
    expect(fitted.map(({ id: _, ...c }) => c)).toEqual(cues)
  })
})
