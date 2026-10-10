// SPDX-License-Identifier: Apache-2.0
// Video and audio (docs/spec/editors.md, Video and audio).
import { describe, expect, it } from 'vitest'
import { createDocument, createMedia, type MediaElement } from '@gladoffice/artboard/model'
import { addMedia, createBlankPptx, openPptx, savePptx, solidPng } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'
import { toBase64 } from '../src/media'

const clip = new Uint8Array(Array.from({ length: 300 }, (_, i) => i % 256))
const poster = `data:image/png;base64,${toBase64(new Uint8Array(solidPng(16, 9, [200, 30, 30])))}`

describe('pptx video and audio import and export as media', () => {
  it('media exports embedded and comes back with its bytes and poster', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Media' })
    const video = createMedia({
      kind: 'video',
      src: `data:video/mp4;base64,${toBase64(clip)}`,
      mimeType: 'video/mp4',
      poster,
      name: 'Intro',
      x: 100,
      y: 100,
      width: 960,
      height: 540,
    })
    const audio = createMedia({
      kind: 'audio',
      src: `data:audio/mpeg;base64,${toBase64(clip.slice(0, 50))}`,
      mimeType: 'audio/mpeg',
      x: 1200,
      y: 100,
    })
    doc.pages[0]!.elements.push(video, audio)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const pics = (await openPptx(bytes)).deck.slides[0]!.elements
    expect(pics.map((e) => e.type === 'picture' && e.media?.kind)).toEqual(['video', 'audio'])

    const { doc: back, report } = await importPptx(bytes)
    expect(report.compat).toEqual([])
    const [v, a] = back.pages[0]!.elements as MediaElement[]
    expect(v).toMatchObject({ type: 'media', kind: 'video', mimeType: 'video/mp4', name: 'Intro' })
    expect(v!.src).toBe(video.src)
    expect(v!.poster).toMatch(/^data:image\/png;base64,/)
    expect([v!.x, v!.y, v!.width, v!.height]).toEqual([100, 100, 960, 540])
    expect(a).toMatchObject({ type: 'media', kind: 'audio', mimeType: 'audio/mpeg' })
    expect(a!.src).toBe(audio.src)
  })

  it("a Play animation is PowerPoint's play command, on click or with the slide", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Show' })
    const video = createMedia({
      kind: 'video',
      src: `data:video/mp4;base64,${toBase64(clip)}`,
      mimeType: 'video/mp4',
    })
    video.animation = { effect: 'play', trigger: 'click', duration: 0, delay: 0, order: 1 }
    const audio = createMedia({
      kind: 'audio',
      src: `data:audio/mpeg;base64,${toBase64(clip)}`,
      mimeType: 'audio/mpeg',
      x: 1300,
    })
    audio.animation = { effect: 'play', trigger: 'auto', duration: 0, delay: 0, order: 0 }
    doc.pages[0]!.elements.push(video, audio)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const opened = await openPptx(bytes)
    const xml = opened.deck.slides[0]!.originalXml
    expect(xml).toContain('cmd="playFrom(0.0)"')
    const { doc: back, report } = await importPptx(bytes)
    expect(report.compat).toEqual([])
    const [v, a] = back.pages[0]!.elements as MediaElement[]
    expect(v!.animation).toMatchObject({ effect: 'play', trigger: 'click' })
    expect(a!.animation).toMatchObject({ effect: 'play', trigger: 'auto' })
  })

  it('a linked clip stays a picture in compatibility mode', async () => {
    const opened = await openPptx(await createBlankPptx())
    addMedia(opened, 0, {
      kind: 'video',
      bytes: clip,
      ext: 'avi',
      offset: { x: 0, y: 0, cx: 6350 * 400, cy: 6350 * 300 },
    })
    const { doc, report } = await importPptx(await savePptx(opened))
    expect(report.compat.map((r) => r.code)).toEqual(['media'])
    expect(doc.pages[0]!.elements[0]!.type).toBe('image')
  })
})

describe('screen recording', () => {
  it('a screen recording saves as its webm clip and comes back', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Recording' })
    const video = createMedia({
      kind: 'video',
      src: `data:video/webm;base64,${toBase64(clip)}`,
      mimeType: 'video/webm',
      poster,
      name: 'Screen Recording',
    })
    doc.pages[0]!.elements.push(video)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    const { doc: back } = await importPptx(bytes)
    const v = back.pages[0]!.elements[0] as MediaElement
    expect(v).toMatchObject({ type: 'media', kind: 'video', mimeType: 'video/webm' })
    expect(v.src).toBe(video.src)
  })
})
