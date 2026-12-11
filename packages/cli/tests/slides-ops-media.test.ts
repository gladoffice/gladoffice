// SPDX-License-Identifier: Apache-2.0
// The slides clipboard, import, media and picture ops through `slides apply`, read back from
// the saved deck (docs/testing/coverage/ai-design.json, slides-op.*). The clipboard payloads
// are what the engine's copy functions make: JSON with base64 parts.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { inlineLocalFiles } from '../src/formats/pptx'
import {
  copyElementData,
  copySlide,
  extractMergeSlideSource,
  model3dPartOf,
  openPptx,
  type PictureElement,
  type TextElement,
} from '@gladoffice/pptx-engine'
import JSZip from 'jszip'
import { run, tinyGlb } from './helpers'
import {
  BUSINESS,
  INCH,
  REPO,
  applyOk,
  applyOps,
  businessDeck,
  model,
  named,
  part,
  readDeck,
} from './slides-ops-helpers'

/** how many decks the engine opened */
const opens = vi.hoisted(() => ({ count: 0 }))
vi.mock('@gladoffice/pptx-engine', async (original) => {
  const engine = await original<typeof import('@gladoffice/pptx-engine')>()
  return {
    ...engine,
    openPptx: (...args: Parameters<typeof engine.openPptx>) => {
      opens.count++
      return engine.openPptx(...args)
    },
  }
})

const T = 60_000
const FX = join(REPO, 'e2e/fixtures/conversion-matrix')
const PNG = join(FX, 'pic.png')
const box = { x: INCH, y: INCH, cx: 4 * INCH, cy: 3 * INCH }
const picture = async (file: string, slide = 2) =>
  named((await model(file)).slides[slide]!.elements, 'Picture 3') as PictureElement

describe('slides ops: duplicate, paste and import', () => {
  it(
    'duplicateSlide inserts a copy after the slide, and clearText empties its text',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'duplicateSlide', target: { slide: 0 } }])
      let deck = await readDeck(file)
      expect(deck.slides).toBe(6)
      expect(deck.pages[1].elements.map((e: { text?: string }) => e.text)).toEqual([
        'Q3 Business Review',
        'Fiscal Year 2026',
      ])
      expect(deck.pages[2].elements[0].text).toBe('Agenda')
      await applyOk(file, [{ op: 'duplicateSlide', target: { slide: 3 }, clearText: true }])
      deck = await readDeck(file)
      expect(deck.slides).toBe(7)
      const copy = deck.pages[4].elements
      expect(copy.map((e: { type: string }) => e.type)).toEqual(['text', 'shape', 'picture'])
      expect(copy.every((e: { text?: string }) => !e.text)).toBe(true)
    },
    T,
  )

  it(
    'pasteSlide lands a copied slide bundle after the given slide',
    async () => {
      const opened = await openPptx(new Uint8Array(readFileSync(BUSINESS)))
      const bundle = JSON.parse(JSON.stringify(copySlide(opened, 3)))
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'pasteSlide', afterIndex: 0, bundle }])
      const deck = await readDeck(file)
      expect(deck.slides).toBe(6)
      expect(deck.pages[1].elements[0].text).toBe('Revenue by Region')
      expect(deck.pages[1].elements[1]).toMatchObject({ type: 'table', rows: 3, cols: 3 })
      expect(deck.pages[2].elements[0].text).toBe('Agenda')
      const bad = await applyOps(file, [{ op: 'pasteSlide', afterIndex: 0 }])
      expect(bad.code).not.toBe(0)
    },
    T,
  )

  it(
    'pasteSlide from another deck file: its slide in the destination theme, or with mode source its own',
    async () => {
      const { dir, file } = businessDeck()
      // a source deck whose theme differs from the business deck's
      const zip = await JSZip.loadAsync(
        readFileSync(join(REPO, 'packages/pptx-engine/tests/fixtures/05_unicode_cjk_emoji.pptx')),
      )
      const theme = await zip.file('ppt/theme/theme1.xml')!.async('string')
      zip.file('ppt/theme/theme1.xml', theme.replace('4F81BD', '123456'))
      const other = join(dir, 'other.pptx')
      writeFileSync(other, await zip.generateAsync({ type: 'uint8array' }))
      const masters = async () =>
        Object.keys((await JSZip.loadAsync(readFileSync(file))).files).filter((p) =>
          /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(p),
        ).length
      const before = await masters()
      const sourceText = (await readDeck(other)).pages[0].elements[0].text
      expect(sourceText).toBeTruthy()
      await applyOk(file, [{ op: 'pasteSlide', afterIndex: -1, from: other, slide: 0 }])
      let deck = await readDeck(file)
      expect(deck.slides).toBe(6)
      expect(deck.pages[0].elements[0].text).toBe(sourceText)
      expect(await masters()).toBe(before)
      await applyOk(file, [{ op: 'pasteSlide', afterIndex: 5, from: other, mode: 'source' }])
      deck = await readDeck(file)
      expect(deck.slides).toBe(7)
      expect(await masters()).toBe(before + 1)
      const bad = await applyOps(file, [
        { op: 'pasteSlide', afterIndex: 0, from: other, slide: 99 },
      ])
      expect(bad.code).not.toBe(0)
      expect(bad.json.message).toMatch(/slide must be 0-\d+: other\.pptx has \d+ slides/)
      const missing = await applyOps(file, [{ op: 'pasteSlide', afterIndex: 0, from: 'nope.pptx' }])
      expect(missing.json.message).toContain('from must be a .pptx file you can read')
      // a paste from a missing slide is one rejected op: best-effort applies the rest
      const partial = await applyOps(
        file,
        [
          { op: 'duplicateSlide', target: { slide: 0 } },
          { op: 'pasteSlide', afterIndex: 0, from: other, slide: 99 },
        ],
        ['--mode', 'best-effort'],
      )
      expect(partial.json.detail.batch).toMatchObject({ applied: 1, failed: 1 })
      expect(partial.json.detail.failures[0]).toMatchObject({ index: 1, op: 'pasteSlide' })
      expect((await readDeck(file)).slides).toBe(8)
    },
    T,
  )

  it(
    'pasteSlide opens a source deck once per batch',
    async () => {
      const { dir } = businessDeck()
      const other = join(dir, 'other.pptx')
      writeFileSync(other, readFileSync(BUSINESS))
      opens.count = 0
      const { ops, errors } = await inlineLocalFiles(
        [0, 1, 2].map((slide) => ({ op: 'pasteSlide', afterIndex: 0, from: other, slide })),
        { cwd: dir, env: {} },
      )
      expect(opens.count).toBe(1)
      expect(errors).toEqual([null, null, null])
      expect(ops.every((op) => 'bundle' in op)).toBe(true)
    },
    T,
  )

  it(
    'pasteElements lands copied elements, their picture included, at the offset',
    async () => {
      const opened = await openPptx(new Uint8Array(readFileSync(BUSINESS)))
      const slide = opened.deck.slides[2]!
      const items = JSON.parse(
        JSON.stringify(
          ['TextBox 2', 'Picture 3'].map((name) =>
            copyElementData(opened, slide, named(slide.elements, name)),
          ),
        ),
      )
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'pasteElements', target: { slide: 4 }, items, dx: INCH, dy: 0 }])
      const els = (await model(file)).slides[4]!.elements
      expect(els).toHaveLength(4)
      const source = slide.elements
      const text = els.find((e) => e.type === 'shape') as TextElement
      expect(text.text!.paragraphs[0]!.runs[0]!.text).toBe('Key Results')
      expect(text.transform.offset.x).toBe(named(source, 'TextBox 2').transform.offset.x + INCH)
      const pic = els.find((e) => e.type === 'picture') as PictureElement
      expect(pic.transform.offset.x).toBe(named(source, 'Picture 3').transform.offset.x + INCH)
      expect(await part(file, 'ppt/slides/_rels/slide5.xml.rels')).toMatch(/relationships\/image/)
    },
    T,
  )

  it(
    'insertSlidePptx lands the slide of a one-slide deck at the given place',
    async () => {
      const { dir, file } = businessDeck()
      // a one-slide deck from create, as the generation pipeline lands one
      const one = join(dir, 'one.pptx')
      const ops = join(dir, 'one.json')
      writeFileSync(
        ops,
        JSON.stringify([
          {
            op: 'addElement',
            target: { slide: 0 },
            kind: 'textbox',
            offset: box,
            paragraphs: [{ runs: [{ text: 'Generated page' }] }],
          },
        ]),
      )
      expect((await run(['create', '--type', 'pptx', '--ops', ops, '--out', one])).code).toBe(0)
      const source = (await extractMergeSlideSource(new Uint8Array(readFileSync(one))))!
      // JSON carries no bytes: the slide has no media, and the target deck has its own layouts
      const payload = { ...source, media: [], layoutChain: [] }
      await applyOk(file, [{ op: 'insertSlidePptx', source: payload, at: 1 }])
      let deck = await readDeck(file)
      expect(deck.slides).toBe(6)
      expect(deck.pages[1].elements.map((e: { text?: string }) => e.text)).toEqual([
        'Generated page',
      ])
      expect(deck.pages[2].elements[0].text).toBe('Agenda')
      await applyOk(file, [{ op: 'insertSlidePptx', source: payload, at: 4, replace: true }])
      deck = await readDeck(file)
      expect(deck.slides).toBe(6)
      expect(deck.pages[4].elements[0].text).toBe('Generated page')
      expect(
        deck.pages.map((p: { elements: { text?: string }[] }) => p.elements[0]?.text),
      ).not.toContain('Revenue by Region')
    },
    T,
  )
})

describe('slides ops: media and pictures', () => {
  it(
    'addMedia embeds a local video and an audio file with their parts',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'addMedia',
          target: { slide: 4 },
          kind: 'video',
          bytes: join(FX, 'viewers/clip.mp4'),
          offset: box,
          poster: { bytes: PNG },
        },
        {
          op: 'addMedia',
          target: { slide: 4 },
          kind: 'audio',
          bytes: join(FX, 'viewers/tone.mp3'),
          offset: { ...box, x: 6 * INCH },
        },
      ])
      const els = (await model(file)).slides[4]!.elements.filter(
        (e) => e.type === 'picture',
      ) as PictureElement[]
      expect(els.map((e) => e.media?.kind)).toEqual(['video', 'audio'])
      const rels = await part(file, 'ppt/slides/_rels/slide5.xml.rels')
      expect(rels).toMatch(/Target="\.\.\/media\/[^"]+\.mp4"/)
      expect(rels).toMatch(/Target="\.\.\/media\/[^"]+\.mp3"/)
      const zipMp4 = await part(file, '[Content_Types].xml')
      expect(zipMp4).toMatch(/Extension="mp4"/)
    },
    T,
  )

  it(
    'addModel3d embeds a GLB model with its poster frame',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'addModel3d', target: { slide: 4 }, bytes: tinyGlb(), ext: 'glb', offset: box },
      ])
      const els = (await model(file)).slides[4]!.elements
      expect(els).toHaveLength(3)
      const pic = els[2] as PictureElement
      expect(pic.type).toBe('picture')
      expect(pic.transform.offset).toEqual(box)
      // the poster picture names the model part, which holds the GLB's bytes
      const path = model3dPartOf(pic)!
      expect(path).toMatch(/^ppt\/media\/[^/]+\.glb$/)
      const zip = await JSZip.loadAsync(readFileSync(file))
      const glb = await zip.file(path)!.async('uint8array')
      expect(Buffer.from(glb).subarray(0, 4).toString('latin1')).toBe('glTF')
      expect(await part(file, '[Content_Types].xml')).toMatch(/Extension="glb"/)
    },
    T,
  )

  it(
    'slides read --full says which pictures are clips or 3D models',
    async () => {
      const { file } = businessDeck()
      const clip = join(FX, 'viewers/clip.mp4')
      await applyOk(file, [
        // design's word for the file: src stands for bytes
        { op: 'addMedia', target: { slide: 4 }, kind: 'video', src: clip, offset: box },
        { op: 'addModel3d', target: { slide: 4 }, bytes: tinyGlb(), ext: 'glb', offset: box },
      ])
      const pictures = (await readDeck(file)).pages[4].elements.filter(
        (e: { type: string }) => e.type === 'picture',
      )
      expect(pictures.map((e: { media?: string }) => e.media)).toEqual(['video', 'model3d'])
    },
    T,
  )

  it(
    'setImageFill puts a picture into a shape, replacePicture swaps the bytes of a picture',
    async () => {
      const { file } = businessDeck()
      const before = await part(file, 'ppt/slides/_rels/slide3.xml.rels')
      await applyOk(file, [
        { op: 'setImageFill', target: { slide: 2, el: 'e_3' }, source: { bytes: PNG } },
        { op: 'replacePicture', target: { slide: 2, el: 'e_4' }, bytes: PNG },
      ])
      const shape = named((await model(file)).slides[2]!.elements, 'TextBox 2') as TextElement
      expect(shape.fill?.type).toBe('image')
      const rels = await part(file, 'ppt/slides/_rels/slide3.xml.rels')
      expect(rels).not.toBe(before)
      const pic = await picture(file)
      const media = rels.match(/Target="\.\.\/(media\/[^"]+)"/g)!
      expect(media.length).toBeGreaterThanOrEqual(1)
      expect(pic.mediaRef).toMatch(/\.png$/)
      const bytes = new Uint8Array(readFileSync(PNG))
      const zip = await JSZip.loadAsync(readFileSync(file))
      const landed = await zip.file(pic.mediaRef)!.async('uint8array')
      expect(Buffer.from(landed).equals(Buffer.from(bytes))).toBe(true)
    },
    T,
  )

  it(
    'setPictureOpacity and setPictureSrcRect change the look of a picture and clear again',
    async () => {
      const { file } = businessDeck()
      const target = { slide: 2, el: 'e_4' }
      await applyOk(file, [
        { op: 'setPictureOpacity', target, opacity: 0.6 },
        { op: 'setPictureSrcRect', target, srcRect: { l: 0.1, t: 0, r: 0.1, b: 0.2 } },
      ])
      let pic = await picture(file)
      expect(pic.opacity).toBeCloseTo(0.6)
      expect(pic.srcRect).toEqual({ l: 0.1, t: 0, r: 0.1, b: 0.2 })
      await applyOk(file, [
        { op: 'setPictureOpacity', target, opacity: 1 },
        { op: 'setPictureSrcRect', target, srcRect: null },
      ])
      pic = await picture(file)
      expect(pic.opacity ?? 1).toBe(1)
      expect(pic.srcRect ?? { l: 0, t: 0, r: 0, b: 0 }).toEqual({ l: 0, t: 0, r: 0, b: 0 })
      const bad = await applyOps(file, [
        { op: 'setPictureSrcRect', target, srcRect: { l: 0.6, r: 0.5 } },
      ])
      expect(bad.code).not.toBe(0)
    },
    T,
  )
})
