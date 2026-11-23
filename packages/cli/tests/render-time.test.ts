// SPDX-License-Identifier: Apache-2.0
// `render --time` draws what the MP4 export draws at that moment (docs/spec/video.md, 6):
// text segments mid-rise, a count up's number, nothing of an entrance before it starts.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import type {
  AnimationEffect,
  ArtboardDocument,
  ElementAnimation,
} from '@gladoffice/artboard/types'
import { findBrowser } from '../src/formats/diagrams'
import { serializeDesign } from '../src/formats/design'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

/** a 600 × 300 white video scene with one big black text playing `animation` */
async function video(text: string, animation: ElementAnimation): Promise<string> {
  const doc: ArtboardDocument = { ...createDocument({ width: 600, height: 300 }), kind: 'video' }
  const scene = doc.pages[0]!
  scene.advanceAfter = 3000
  scene.background = '#ffffff'
  const el = createText({ id: 't', x: 40, y: 40, width: 520, height: 220, text, fontSize: 160 })
  scene.elements = [Object.assign(el, { color: '#000000', animation })]
  const dir = tempDir()
  const file = join(dir, 'motion.glad')
  writeFileSync(file, await serializeDesign(doc))
  return file
}

/** the dark pixels of the frame `time` ms into `file` */
async function ink(file: string, time: number): Promise<number> {
  const r = await run(['render', file, '--out', tempDir(), '--time', String(time), '--json'])
  expect(r.code, r.stdout).toBe(0)
  const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
  let n = 0
  for (let i = 0; i < png.data.length; i += 4) if (png.data[i]! < 96) n++
  return n
}

const step = (effect: AnimationEffect, over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect,
  duration: 1200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  easing: 'linear',
  ...over,
})

describe.skipIf(!findBrowser())('render --time as the export draws it', () => {
  it('render --time draws text segments mid-rise', async () => {
    const file = await video('Hm', step('text-rise', { split: 'line', delay: 300 }))
    const end = await ink(file, 2000)
    expect(end).toBeGreaterThan(1000)
    // before the step: nothing; half-way: the line partly risen inside its clip
    expect(await ink(file, 200)).toBe(0)
    const mid = (await ink(file, 900)) / end
    expect(mid).toBeGreaterThan(0.1)
    expect(mid).toBeLessThan(0.9)
  }, 180_000)

  it("render --time draws a count-up's number at that time", async () => {
    const file = await video('100', step('count-up'))
    const end = await ink(file, 2000)
    // 900 ms into 1200 the number reads 75, two figures where the end has three
    const mid = await ink(file, 900)
    expect(Math.abs(mid - end) / end).toBeGreaterThan(0.1)
  }, 180_000)

  it('render --time shows nothing of a decode before its step starts', async () => {
    const file = await video('Oslo', step('decode', { delay: 600, duration: 800 }))
    expect(await ink(file, 400)).toBe(0)
    expect(await ink(file, 2000)).toBeGreaterThan(1000)
  }, 180_000)

  it('render --time draws the film look over the frame', async () => {
    // a white scene, darkened by the grade and its corners by the vignette (film-post.md, 11.3)
    const file = await video('', step('fade'))
    const doc = await readGladFile(file)
    await writeGladFile(file, { ...doc, film: { brightness: 0.5, vignette: 1 } })
    const r = await run(['render', file, '--out', tempDir(), '--time', '2000', '--json'])
    expect(r.code, r.stdout).toBe(0)
    const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
    const at = (x: number, y: number) => png.data[(y * png.width + x) * 4]!
    const centre = at(png.width >> 1, png.height >> 1)
    expect(centre).toBeGreaterThan(110)
    expect(centre).toBeLessThan(145)
    expect(at(1, 1)).toBeLessThan(centre - 40)
  }, 180_000)

  it('render --time draws a light field at its clock, as the export does', async () => {
    // a ribbon growing from a point (docs/spec/video.md, 14): its light at 0.1 s and at 1.5 s
    const file = await video('', step('fade'))
    const doc = (await readGladFile(file)) as ArtboardDocument
    const scene = doc.pages[0]!
    scene.background = '#000000'
    scene.elements = [
      {
        id: 'lf',
        type: 'lightfield',
        x: 0,
        y: 0,
        width: 600,
        height: 300,
        rotation: 0,
        opacity: 1,
        field: {
          layers: [{ kind: 'strands', count: 40, points: 80 }],
          keys: {
            'layers.0.reveal': [
              { at: 0, value: 0 },
              { at: 1500, value: 1 },
            ],
          },
        },
      } as ArtboardDocument['pages'][number]['elements'][number],
    ]
    await writeGladFile(file, doc)
    const lit = async (time: number) => {
      const r = await run(['render', file, '--out', tempDir(), '--time', String(time), '--json'])
      expect(r.code, r.stdout).toBe(0)
      const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
      let n = 0
      for (let i = 0; i < png.data.length; i += 4)
        if (png.data[i]! + png.data[i + 1]! + png.data[i + 2]! > 120) n++
      return n
    }
    const early = await lit(100)
    const late = await lit(1500)
    // the still moment (0) is a point; at its clock the ribbon has grown
    expect(late).toBeGreaterThan(early * 3)
    expect(late).toBeGreaterThan(500)
  }, 180_000)
})
