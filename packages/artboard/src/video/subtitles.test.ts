// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { captionsFile } from './subtitles'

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
