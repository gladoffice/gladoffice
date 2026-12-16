// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The HyperFrames import's measuring on the content origin (docs/spec/video.md, 5, An
// untrusted file): the content page's half. jsdom lays nothing out, so boxes are not checked
// here (e2e/web/hyperframes.spec.ts measures in Chromium); what is read and sent is.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, MediaElement } from '../../types'
import { createMedia } from '../../media/media'
import { createDocument, createPage } from '../../utils/factory'
import { renderPageMarkup } from '../html/render'
import { cleanComposition } from './import'
import { answerParent, hexColour, measureComposition } from './measure'
import { MEASURED, asMeasured } from './measure-protocol'
import { compositionDocument } from './read'
import { writeComposition } from './write'

const FIXTURE = readFileSync(
  join(import.meta.dirname, '../../../../../fixtures/hyperframes/harbour-title.html'),
  'utf8',
)

/** a document of its own to lay the page out in, as the content page's is */
function page(): Document {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  return frame.contentDocument!
}

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('measuring a composition on the content origin', () => {
  it('the measuring page lays the composition out in its own document and runs none of its scripts', async () => {
    const clean = cleanComposition(FIXTURE, new Map())
    const doc = page()
    const measured = await measureComposition(clean.html, 'harbour-title', clean.notes, doc)
    // the page's document is the cleaned composition now, with its policy first
    expect(doc.head.firstElementChild!.getAttribute('http-equiv')).toBe('Content-Security-Policy')
    expect(doc.querySelectorAll('script')).toHaveLength(0)
    expect((window as { __hyperframesScriptRan?: boolean }).__hyperframesScriptRan).toBeUndefined()
    expect(measured).toMatchObject({
      width: 1280,
      height: 720,
      duration: 6000,
      name: 'harbour-title',
    })
    const texts = measured.nodes.filter((n) => n.kind === 'text')
    expect(texts.map((n) => [n.text, n.time])).toEqual([
      ['Morning at the harbour', { start: 500, duration: 2500 }],
      ['Boats leave at seven', { start: 3500, duration: 2000 }],
    ])
    expect(measured.nodes.find((n) => n.kind === 'box')).toMatchObject({
      name: 'band',
      fill: '#f2b134',
    })
    expect(Object.keys(measured.keyframes).sort()).toEqual(['drift', 'rise-in'])
    expect(measured.notes).toEqual([{ kind: 'script', gsap: false }])
    // what goes back is what the app takes, field for field
    expect(asMeasured(structuredClone(measured))).toEqual(measured)
  })

  it('answers its parent with the measurements or what went wrong', async () => {
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => undefined)
    await answerParent({ html: 42 })
    expect(post).toHaveBeenCalledWith(
      { type: MEASURED, error: 'Not a composition to measure.' },
      '*',
    )
  })

  it('HyperFrames keeps media start, rate, volume and fades through the measuring page', async () => {
    const video = {
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
      id: 'v',
      volume: 0.5,
      time: { start: 1000, end: 3000 },
      clip: { offset: 1500, rate: 2, fadeIn: 200, fadeOut: 400 },
    }
    const talk = {
      ...createMedia({
        kind: 'audio',
        src: `data:audio/wav;base64,${btoa('RIFFxxxxWAVE')}`,
        mimeType: 'audio/wav',
      }),
      id: 'a',
      clip: { offset: 500, rate: 0.5 },
    }
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
      pages: [{ ...createPage(), advanceAfter: 4000, elements: [video, talk] }],
    }
    const written = writeComposition(doc, {
      scene: (i, fileFor) => renderPageMarkup(doc, i, () => null, fileFor),
    })
    const clean = cleanComposition(written.html, written.media)
    const measured = await measureComposition(clean.html, 'clips', clean.notes, page())
    expect(measured.nodes.filter((n) => n.kind === 'video' || n.kind === 'audio')).toHaveLength(2)
    const els = compositionDocument(measured).doc.pages[0]!.elements as MediaElement[]
    const v = els.find((e) => e.kind === 'video')!
    const a = els.find((e) => e.kind === 'audio')!
    expect([v.clip, v.volume]).toEqual([video.clip, 0.5])
    expect(a.clip).toEqual(talk.clip)
  })

  it('reads computed colours', () => {
    expect(hexColour('rgb(242, 177, 52)')).toBe('#f2b134')
    expect(hexColour('rgba(0, 0, 0, 0)')).toBeNull()
    expect(hexColour('rgba(255, 255, 255, 0.5)')).toBe('#ffffff80')
  })
})
