// SPDX-License-Identifier: Apache-2.0
// A template's library music when a document is made from it (docs/spec/video.md, 1,
// Templates with sound and captions; Score snapshot).
import { describe, expect, it } from 'vitest'
import type { AudioClip } from '../types'
import type { ResolvedAudio } from '../agent/op-common'
import { scoreDataUrl } from '../media/backgroundMusic'
import { createDocument } from '../utils/factory'
import { createMedia } from '../media/media'
import { storedScore } from './clips'
import { renderTemplateMusic } from './template-music'

const MP3 = 'data:audio/mpeg;base64,SUQzBAAAAAAA'
const music = (over: Partial<AudioClip>): AudioClip => ({
  id: 'm',
  track: 'music',
  src: '',
  piece: 'theme-01',
  name: 'Theme',
  start: 0,
  duration: 4000,
  ...over,
})

describe('score snapshot', () => {
  it('a template refers to library music by id and a document made from it stores the score', async () => {
    const library = scoreDataUrl('{"format": "gladmusic", "meta": {"title": "Now"}}')
    const asked: [string, string | undefined][] = []
    const render = async (piece: string, score?: string): Promise<ResolvedAudio> => {
      asked.push([piece, score])
      return { src: MP3, name: 'Theme', score: score ?? library, bpm: 100 }
    }
    const template = [music({}), music({ id: 'n', start: 4000 })]
    const { clips, failed } = await renderTemplateMusic(template, render)
    expect(failed).toBe(0)
    expect(asked).toEqual([
      ['theme-01', undefined],
      ['theme-01', undefined],
    ])
    expect(clips.map((c) => [c.piece, c.src, c.score, c.bpm])).toEqual([
      ['theme-01', MP3, library, 100],
      ['theme-01', MP3, library, 100],
    ])
    // the template itself is unchanged: it keeps naming the piece only
    expect(template[0]).not.toHaveProperty('score')
  })

  it('a document plays its stored score after the library piece changes', async () => {
    const kept = scoreDataUrl('{"format": "gladmusic", "meta": {"title": "Then"}}')
    const asked: (string | undefined)[] = []
    const render = async (_piece: string, score?: string): Promise<ResolvedAudio> => {
      asked.push(score)
      return { src: MP3, name: 'Theme', score: score ?? 'the library now' }
    }
    // music that has its score renders that score, never the library's piece
    const { clips } = await renderTemplateMusic([music({ score: kept })], render)
    expect(asked).toEqual([kept])
    expect(clips[0]!.score).toBe(kept)
    // a piece a document already stores: its clips', else its page music's unless edited
    const doc = createDocument({ name: 'x', width: 10, height: 10 })
    const page = createMedia({ kind: 'audio', src: MP3, mimeType: 'audio/mpeg', name: 'm' })
    page.music = { piece: 'theme-01', name: 'Theme', score: kept }
    doc.pages[0]!.elements = [page]
    expect(storedScore(doc, 'theme-01')).toBe(kept)
    expect(storedScore(doc, 'other')).toBeUndefined()
    page.music.edited = true
    expect(storedScore(doc, 'theme-01')).toBeUndefined()
    expect(storedScore({ ...doc, audio: [music({ score: 'clip' })] }, 'theme-01')).toBe('clip')
  })
})
