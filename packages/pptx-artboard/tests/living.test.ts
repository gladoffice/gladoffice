// SPDX-License-Identifier: Apache-2.0
// Living pictures and their sound in a .pptx (docs/spec/living-photo.md, 4.5 and 5): a clip or photo
// that has our mark is a living picture again, and a save keeps the clip.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  createMedia,
  createShape,
  effectsOf,
  type ArtboardDocument,
  type CanvasElement,
  type ImageElement,
} from '@gladoffice/artboard/model'
import { setPlaysWithSlide } from '@gladoffice/artboard/animation/effects'
import {
  inFile,
  livingInFile,
  livingMark,
  type InFile,
} from '@gladoffice/artboard/export/living-mark'
import { withLivingVideos } from '@gladoffice/artboard/export/living-pptx'
import { loopSoundOf } from '@gladoffice/artboard/sound/loop-sound'
import { loadSfx, sfxWav } from '@gladoffice/music-core/sfx'
import { toBase64 } from '@gladoffice/platform/base64'
import { solidPng } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'
import { savePptxOnto } from '../src/save'

const png = (r: number) =>
  `data:image/png;base64,${toBase64(new Uint8Array(solidPng(16, 9, [r, 30, 30])))}`
const [PHOTO, MASKS, POSTER] = [png(200), png(100), png(50)]
const MP4 = `data:video/mp4;base64,${toBase64(new Uint8Array(300).map((_, i) => i))}`

const living = (): ImageElement => ({
  ...createImage({ id: 'p', src: PHOTO, x: 100, y: 100, width: 960, height: 540 }),
  name: 'Sea',
  alt: 'Waves at dusk',
  naturalAspect: 1.7778,
  cropX: 0.25,
  flipH: true,
  living: { v: 1, seed: 7, layers: [{ kind: 'glow', amount: 1 }], masks: MASKS, horizon: 0.4 },
  animation: { effect: 'living-photo', trigger: 'loop', duration: 8000, delay: 0, order: 0 },
})

/** the clip `withLivingVideos` makes of the picture */
function clipOf(el: ImageElement): InFile {
  const film = createMedia({ kind: 'video', src: MP4, mimeType: 'video/mp4', poster: POSTER })
  film.loop = true
  setPlaysWithSlide(film, true, 0)
  return inFile(el, livingMark(el)!, film)
}
const deck = (...elements: CanvasElement[]): ArtboardDocument => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = elements
  return doc
}
const first = (doc: ArtboardDocument) => doc.pages[0]!.elements[0]!
const parts = (bytes: Uint8Array) => unzipSync(bytes)
const slide = (bytes: Uint8Array) => strFromU8(parts(bytes)['ppt/slides/slide1.xml']!)
const media = (bytes: Uint8Array) => Object.keys(parts(bytes)).filter((p) => /\/media\/./.test(p))

/** a file opened, changed and saved onto itself */
async function saved(bytes: Uint8Array, change: (doc: ArtboardDocument) => void) {
  const { doc, source } = await importPptx(bytes)
  const now = structuredClone(doc)
  change(now)
  const snapshot = livingInFile(doc, source.living ?? {})
  const written = await withLivingVideos(now, snapshot)
  return { written, ...(await savePptxOnto(written, { bytes, snapshot, source })) }
}

describe('living pictures in a .pptx', () => {
  it('a clip with our mark opens as the living picture it was made of', async () => {
    const { bytes, notice } = await exportPptx(deck(clipOf(living())))
    expect(notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const el = first((await importPptx(bytes)).doc) as ImageElement
    const want = living()
    expect(el).toMatchObject({
      type: 'image',
      src: PHOTO,
      name: 'Sea',
      alt: 'Waves at dusk',
      cropX: 0.25,
      flipH: true,
      width: 960,
      living: want.living,
    })
    expect(effectsOf(el)).toMatchObject([{ effect: 'living-photo', duration: 8000 }])
  })

  it('a clip without the mark, or whose video is another now, stays a clip', async () => {
    const plain = clipOf(living())
    delete plain.livingMark
    const { bytes } = await exportPptx(deck(plain))
    expect(slide(bytes)).not.toContain('glad:living')
    expect(first((await importPptx(bytes)).doc).type).toBe('media')

    const files = parts((await exportPptx(deck(clipOf(living())))).bytes)
    const video = Object.keys(files).find((p) => p.endsWith('.mp4'))!
    files[video] = strToU8('another video')
    expect(first((await importPptx(zipSync(files))).doc).type).toBe('media')
  })

  it('a living picture that is a photo in the file keeps its settings and painted masks', async () => {
    const { bytes } = await exportPptx(await withLivingVideos(deck({ ...living(), rotation: 10 })))
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const el = first((await importPptx(bytes)).doc) as ImageElement
    expect(el).toMatchObject({ type: 'image', rotation: 10, living: living().living })
    // another photo put in its place in PowerPoint is not that living picture
    const files = parts(bytes)
    const at = Object.keys(files).find(
      (p) => p.startsWith('ppt/media/') && toBase64(files[p]!) === PHOTO.split(',')[1],
    )!
    files[at] = new Uint8Array(solidPng(16, 9, [1, 2, 3]))
    expect((first((await importPptx(zipSync(files))).doc) as ImageElement).living).toBeUndefined()
  })

  it('a save keeps the clip, moved or with another effect on the slide, and it still plays', async () => {
    const { bytes } = await exportPptx(deck(clipOf(living()), createShape({ id: 's' })))
    const out = await saved(bytes, (doc) => {
      first(doc).x = 300
      doc.pages[0]!.elements[1]!.animation = {
        effect: 'fade',
        trigger: 'click',
        duration: 500,
        delay: 0,
        order: 1,
      }
    })
    expect(out.notice).toEqual([])
    expect(media(out.bytes).filter((p) => p.endsWith('.mp4'))).toHaveLength(1)
    expect(slide(out.bytes)).toContain('playFrom(0.0)')
    expect(slide(out.bytes)).toContain('repeatCount="indefinite"')
    const again = await importPptx(out.bytes)
    expect(first(again.doc)).toMatchObject({ type: 'image', x: 300, living: living().living })
    // and the next save of the same session, too
    const next = await savePptxOnto(
      { ...out.written, pages: out.written.pages.map((p) => ({ ...p, notes: 'Hello' })) },
      { bytes: out.bytes, snapshot: out.written, source: out.source },
    )
    expect(slide(next.bytes)).toContain('playFrom(0.0)')
    expect(media(next.bytes).filter((p) => p.endsWith('.mp4'))).toHaveLength(1)
  })

  it('with another photo it is saved as that photo, living, without the old clip', async () => {
    const { bytes } = await exportPptx(deck(clipOf(living())))
    const out = await saved(bytes, (doc) => {
      const el = first(doc) as ImageElement
      el.src = png(120)
      el.living!.layers = [{ kind: 'glow', amount: 0.3 }]
    })
    expect(media(out.bytes).some((p) => p.endsWith('.mp4'))).toBe(false)
    const el = first((await importPptx(out.bytes)).doc) as ImageElement
    expect(el.living).toEqual({ ...living().living, layers: [{ kind: 'glow', amount: 0.3 }] })
  })

  it('the photo and the masks leave the file with the picture', async () => {
    const { bytes } = await exportPptx(deck(clipOf(living()), createShape({ id: 's' })))
    expect(media(bytes)).toHaveLength(4)
    const out = await saved(bytes, (doc) => void doc.pages[0]!.elements.shift())
    expect(media(out.bytes)).toEqual([])
  })

  it('a sound goes over and over from the start of its slide, and is the same sound when opened', async () => {
    await loadSfx(['rain-loop'])
    const src = `data:audio/wav;base64,${toBase64(sfxWav('rain-loop'))}`
    const sound = createMedia({ kind: 'audio', src, mimeType: 'audio/wav' })
    sound.loop = true
    setPlaysWithSlide(sound, true, 0)
    const { bytes } = await exportPptx(deck(sound))
    expect(slide(bytes)).toContain('repeatCount="indefinite"')
    expect(slide(bytes)).toContain('playFrom(0.0)')
    const el = first((await importPptx(bytes)).doc)
    expect(loopSoundOf(el)).toBe('rain-loop')
    expect(effectsOf(el)).toMatchObject([{ effect: 'play', trigger: 'auto' }])
  })
})
