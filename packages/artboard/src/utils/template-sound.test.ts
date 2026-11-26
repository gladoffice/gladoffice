// SPDX-License-Identifier: Apache-2.0
// A video template's sound and captions (docs/spec/video.md, 1, Templates with sound and
// captions).
import { describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, AudioClip, Template } from '../types'
import { createDocument, createPage, createText, docFromTemplate } from './factory'
import { takeTemplate } from './take-template'
import { templateMusic, templateMusicFor } from './template-sound'
import { renderTemplateMusic } from '../video/template-music'

const MUSIC: AudioClip = {
  id: 'music',
  track: 'music',
  src: '',
  piece: 'classical-bach-air',
  name: 'Air',
  start: 0,
  duration: 15000,
  volume: 0.6,
  fadeOut: 1500,
  loop: true,
}
const WHOOSH: AudioClip = {
  id: 'whoosh',
  track: 'sfx',
  src: 'whoosh',
  name: 'Whoosh',
  start: 2000,
  duration: 600,
}

function template(over: Partial<Template> = {}): Template {
  const page = createPage('#101010')
  page.id = 'p1'
  page.elements = [
    createText({ id: 'title', text: 'Hello', time: { start: 500, end: 3000 } }),
    createText({ id: 'sub', text: 'World', time: { start: 1200 } }),
  ]
  return {
    id: 'mobile-video-x',
    name: 'X',
    category: 'mobile-video',
    tags: [],
    width: 1080,
    height: 1920,
    palette: [],
    pages: [page],
    audio: [MUSIC, WHOOSH],
    captions: {
      cues: [
        { id: 'c1', start: 0, end: 2500, text: 'First' },
        { id: 'c2', start: 2500, end: 5000, text: 'Second' },
      ],
      style: { position: 'top' },
    },
    ...over,
  } as Template
}

const fresh = (ids: string[], old: string[]) => ids.every((id) => !!id && !old.includes(id))

describe('a video template with sound and captions', () => {
  it('a video template brings its sound and captions to a new video', () => {
    const t = template()
    const doc = docFromTemplate(t)
    // the sound effect comes at once, with a fresh id; the library piece waits to be rendered
    expect(doc.audio?.map(({ id: _, ...c }) => c)).toEqual([(({ id: _, ...c }) => c)(WHOOSH)])
    expect(
      fresh(
        doc.audio!.map((c) => c.id),
        ['music', 'whoosh'],
      ),
    ).toBe(true)
    expect(doc.captions?.cues.map((c) => [c.start, c.end, c.text])).toEqual([
      [0, 2500, 'First'],
      [2500, 5000, 'Second'],
    ])
    expect(
      fresh(
        doc.captions!.cues.map((c) => c.id),
        ['c1', 'c2'],
      ),
    ).toBe(true)
    expect(doc.captions?.style).toEqual({ position: 'top' })
    // the template itself is untouched (it is module-cached)
    expect(t.audio).toEqual([MUSIC, WHOOSH])
    // a design template carries neither into a design
    const poster = docFromTemplate(template({ category: 'poster' }))
    expect(poster.audio).toBeUndefined()
    expect(poster.captions).toBeUndefined()
  })

  it("a template's library music is rendered when the template is used", async () => {
    const music = templateMusic(template())
    expect(music.map((c) => c.piece)).toEqual(['classical-bach-air'])
    expect(
      fresh(
        music.map((c) => c.id),
        ['music'],
      ),
    ).toBe(true)
    const render = vi.fn(async (id: string) => ({
      src: `data:audio/mpeg;base64,${btoa(id)}`,
      name: 'Air on the G String',
      duration: 20000,
    }))
    const { clips, failed } = await renderTemplateMusic(music, render)
    // a template's clip has no stored score: the library's piece renders
    expect(render).toHaveBeenCalledWith('classical-bach-air', undefined)
    expect(failed).toBe(0)
    // the clip as the template places it, with the rendered bytes and the piece kept
    expect(clips).toEqual([
      { ...MUSIC, id: music[0]!.id, src: `data:audio/mpeg;base64,${btoa('classical-bach-air')}` },
    ])
    // a piece that cannot be rendered is left out and counted
    const broken = await renderTemplateMusic(music, async () => {
      throw new Error('no worker')
    })
    expect(broken).toEqual({ clips: [], failed: 1 })
    // nothing to render without library music
    expect(templateMusic(template({ audio: [WHOOSH] }))).toEqual([])
    expect(templateMusic(template({ category: 'poster' }))).toEqual([])
  })

  it('element times survive using a template', () => {
    const doc = docFromTemplate(template())
    const els = doc.pages[0]!.elements
    expect(els.map((e) => e.id)).not.toContain('title')
    expect(els.map((e) => e.time)).toEqual([{ start: 500, end: 3000 }, { start: 1200 }])
    // taking it whole into an empty video, too
    const video: ArtboardDocument = {
      ...createDocument({ width: 1080, height: 1920 }),
      kind: 'video',
    }
    takeTemplate(video, template())
    expect(video.pages[0]!.elements.map((e) => e.time)).toEqual([
      { start: 500, end: 3000 },
      { start: 1200 },
    ])
  })

  it("taking a template whole replaces a video's own sound and captions", () => {
    // an empty video takes the template's sound effects and captions
    const empty: ArtboardDocument = {
      ...createDocument({ width: 1080, height: 1920 }),
      kind: 'video',
    }
    takeTemplate(empty, template())
    expect(empty.audio?.map((c) => c.src)).toEqual(['whoosh'])
    expect(empty.captions?.cues).toHaveLength(2)
    // a video with its own loses them for the template's
    const own: AudioClip = { ...WHOOSH, id: 'mine', src: 'chime', name: 'Chime' }
    const mine: ArtboardDocument = {
      ...createDocument({ width: 1080, height: 1920 }),
      kind: 'video',
      audio: [own],
      captions: { cues: [{ id: 'k', start: 0, end: 1000, text: 'Mine' }] },
    }
    expect(templateMusicFor(mine, template({ audio: [MUSIC] }))).toHaveLength(1)
    takeTemplate(mine, template())
    expect(mine.audio?.map((c) => c.src)).toEqual(['whoosh'])
    expect(mine.captions?.cues.map((c) => c.text)).not.toContain('Mine')
    // a template with no sound leaves the video silent, without captions
    takeTemplate(mine, template({ audio: [], captions: { cues: [] } }))
    expect(mine.audio).toBeUndefined()
    expect(mine.captions).toBeUndefined()
    // a design taking a video template stays a design, without sound
    const design = createDocument({ width: 1080, height: 1920 })
    takeTemplate(design, template())
    expect(design.audio).toBeUndefined()
    expect(design.captions).toBeUndefined()
  })

  it("a template's sound file is taken with its bytes, as library music is", async () => {
    // after loading, its src is the file's URL (resolveAssetRefs); in the CLI still asset:
    const SCORE: AudioClip = {
      id: 'score',
      track: 'music',
      src: 'https://tmpl0.test/img/video-x.mp3',
      name: 'Score',
      start: 0,
      duration: 24000,
    }
    const t = template({ audio: [SCORE, WHOOSH] })
    // never a URL in the document: it waits, as a piece does
    expect(docFromTemplate(t).audio?.map((c) => c.src)).toEqual(['whoosh'])
    const pending = templateMusic(t)
    expect(pending.map((c) => c.src)).toEqual([SCORE.src])
    expect(templateMusic(template({ audio: [{ ...SCORE, src: 'asset:video-x.mp3' }] }))).toHaveLength(1)
    const render = vi.fn()
    const file = vi.fn(async (src: string) => `data:audio/mpeg;base64,${btoa(src)}`)
    const { clips, failed } = await renderTemplateMusic(pending, render, file)
    expect(render).not.toHaveBeenCalled()
    expect(file).toHaveBeenCalledWith(SCORE.src)
    expect(failed).toBe(0)
    expect(clips).toEqual([
      { ...SCORE, id: pending[0]!.id, src: `data:audio/mpeg;base64,${btoa(SCORE.src)}` },
    ])
    // taken whole into a video: the bytes join it
    const video: ArtboardDocument = { ...createDocument({ width: 1080, height: 1920 }), kind: 'video' }
    const music = templateMusicFor(video, t)
    takeTemplate(video, t)
    video.audio = [...(video.audio ?? []), ...(await renderTemplateMusic(music, render, file)).clips]
    expect(video.audio.map((c) => c.src.slice(0, 22))).toEqual(['whoosh', 'data:audio/mpeg;base64'])
    // a file that cannot be fetched is left out and counted
    const lost = await renderTemplateMusic(pending, render, async () => {
      throw new Error('offline')
    })
    expect(lost).toEqual({ clips: [], failed: 1 })
  })
})
