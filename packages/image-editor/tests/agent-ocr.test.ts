// SPDX-License-Identifier: Apache-2.0
// The agent's Recognize text (docs/spec/image-editor.md, AI and Recognize text): the dialog's
// area, lines and text layers through `recognizeText`, with the recognizer faked; the Image
// tab's surface reads in the chosen language, else the remembered or interface one.
import { describe, expect, it, vi } from 'vitest'
import type { OcrPass, OcrWord } from '@gladoffice/ocr'
import { PictureDoc } from '../src/doc'
import { applyImageOps, type ApplyEnv } from '../src/agent'
import { createPictureAgentSurface } from '../src/agent/surface'
import { rectMask } from '../src/selection'
import { solid } from './harness'

const engine = vi.hoisted(() => ({ langs: [] as string[], recognized: () => {} }))
vi.mock('../src/ocr/engine', () => ({
  recognize: async (
    _p: unknown,
    langs: string[],
    _signal: AbortSignal,
    progress: (share: number) => void,
  ) => {
    engine.langs = langs
    for (const share of [0.25, 0.27, 1]) progress(share)
    engine.recognized()
    return pass([word('Hallo', 0, 0, 0), word('Welt', 0, 1, 0)])
  },
}))

const word = (text: string, x: number, line: number, block: number): OcrWord => ({
  text,
  x0: x,
  y0: line * 20,
  x1: x + 30,
  y1: line * 20 + 12,
  confidence: 90,
  block,
  line,
})
const pass = (words: OcrWord[]): OcrPass => ({
  png: new Uint8Array(),
  width: 0,
  height: 0,
  rotation: 0,
  words,
  score: 90,
})

const picture = () => new PictureDoc(120, 80, solid(120, 80, [255, 255, 255, 255]))

/** a recognizer that reads two lines in two blocks and remembers what it was given */
function reader() {
  const seen: { width: number; height: number; language: string | undefined }[] = []
  const ocr: ApplyEnv['ocr'] = async (pixels, language) => {
    seen.push({ width: pixels.width, height: pixels.height, language })
    return pass([word('Total', 0, 0, 0), word('42', 40, 0, 0), word('Paid', 0, 1, 1)])
  }
  return { seen, ocr }
}

describe('recognizeText', () => {
  it('returns the text of the whole picture and changes nothing', async () => {
    const doc = picture()
    const { seen, ocr } = reader()
    const result = await applyImageOps(doc, [{ op: 'recognizeText', language: 'deu' }], { ocr })
    expect(result).toMatchObject({ changed: false })
    expect('summary' in result && result.summary[0]).toMatch(
      /^2 line\(s\) read in the picture: "Total 42\\n\\nPaid"; lines: /,
    )
    expect(seen).toEqual([{ width: 120, height: 80, language: 'deu' }])
    expect(doc.layers.length).toBe(1)
    expect(doc.history.size).toBe(0)
  })

  it('the summary gives each line with its box', async () => {
    const doc = picture()
    doc.selection = rectMask(120, 80, 10, 20, 100, 70)
    const result = await applyImageOps(doc, [{ op: 'recognizeText' }], { ocr: reader().ocr })
    const summary = 'summary' in result ? result.summary[0]! : ''
    // in picture pixels: offset by the selection's corner
    expect(JSON.parse(summary.slice(summary.indexOf('; lines: ') + 9))).toEqual([
      { text: 'Total 42', box: [10, 20, 80, 32], block: 0 },
      { text: 'Paid', box: [10, 40, 40, 52], block: 1 },
    ])
  })

  it('reads the selection box and adds a text layer a line at its place, as one step', async () => {
    const doc = picture()
    doc.selection = rectMask(120, 80, 10, 20, 100, 70)
    const { seen, ocr } = reader()
    const placed: { x: number; y: number; value: string; color: string }[] = []
    const text: ApplyEnv['text'] = async (d, spec) => {
      placed.push({ x: spec.x, y: spec.y, value: spec.value, color: spec.color })
      d.addLayer(solid(d.width, d.height, [0, 0, 0, 0]), spec.value, 'text')
    }
    const colors = { foreground: '#112233', background: '#ffffff' }
    const result = await applyImageOps(doc, [{ op: 'recognizeText', addLayers: true }], {
      ocr,
      text,
      colors,
    })
    expect(seen).toEqual([{ width: 90, height: 50, language: undefined }])
    // the lines' boxes are back in picture pixels: offset by the selection's corner
    expect(placed).toEqual([
      { x: 10, y: 20, value: 'Total 42', color: '#112233' },
      { x: 10, y: 40, value: 'Paid', color: '#112233' },
    ])
    expect('summary' in result && result.summary[0]).toMatch(
      /in the selection: .*; added as text layers #1–#2$/,
    )
    expect(doc.layers.map((l) => l.name)).toEqual([doc.layers[0]!.name, 'Total 42', 'Paid'])
    expect(doc.history.size).toBe(1)
  })

  it('refuses text layers that would take more memory than the bound, adding none', async () => {
    // every layer is the picture's size: 60 lines of a 300 dpi letter page would be about 2 GB
    const doc = new PictureDoc(2550, 3300, solid(2550, 3300, [255, 255, 255, 255]))
    const lines = Array.from({ length: 60 }, (_, i) => word(`Line ${i}`, 0, i, 0))
    const text = vi.fn<NonNullable<ApplyEnv['text']>>()
    const result = await applyImageOps(doc, [{ op: 'recognizeText', addLayers: true }], {
      ocr: async () => pass(lines),
      text,
    })
    expect(result).toMatchObject({
      failure: { op: 'recognizeText', error: /60 text layers .* at most 512 MB/ },
    })
    expect(text).not.toHaveBeenCalled()
    expect(doc.layers.length).toBe(1)
    // a few lines fit: the same picture takes them
    const few = await applyImageOps(doc, [{ op: 'recognizeText', addLayers: true }], {
      ocr: async () => pass(lines.slice(0, 3)),
      text: async (d, spec) => void d.addLayer(solid(1, 1, [0, 0, 0, 0]), spec.value, 'text'),
    })
    expect(few).toMatchObject({ changed: true })
    expect(doc.layers.length).toBe(4)
  })

  it('says when there is no text, and is refused where no recognizer runs', async () => {
    const doc = picture()
    const empty: ApplyEnv = { ocr: async () => pass([]) }
    const none = await applyImageOps(doc, [{ op: 'recognizeText' }], empty)
    expect('summary' in none && none.summary[0]).toBe('no text found in the picture')
    expect(await applyImageOps(doc, [{ op: 'recognizeText' }])).toMatchObject({
      failure: { op: 'recognizeText', error: /needs the text recognizer/ },
    })
    // a language the reader has no files for is rejected before anything runs
    expect(
      await applyImageOps(doc, [{ op: 'recognizeText', language: 'xx' }], empty),
    ).toMatchObject({ failure: { op: 'recognizeText' } })
  })

  const tab = (doc: PictureDoc) =>
    createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      undo: () => doc.undo(),
      lang: () => 'fr',
    })

  it("the Image tab's surface reads in the chosen language and English, else the interface language's", async () => {
    const doc = picture()
    const surface = tab(doc)
    await surface.inspect({})
    await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    const apply = (ops: unknown[]) =>
      surface.execute({
        runId: 'r1',
        call: { id: 'c', name: 'image_apply', input: { ops } },
      } as never)
    const chosen = await apply([{ op: 'recognizeText', language: 'jpn' }])
    expect(chosen.ok && chosen.value.output).toContain('Hallo')
    // a reading changes neither the picture nor the selection, and says so
    expect(chosen.ok && chosen.value.summary).toBe('Read the picture')
    expect(engine.langs).toEqual(['jpn', 'eng'])
    await apply([{ op: 'recognizeText' }])
    expect(engine.langs).toEqual(['fra', 'eng'])
  })

  it('reports each tenth of a stage to keep the call alive, and a Stop between the lines rolls back', async () => {
    const doc = picture()
    const surface = tab(doc)
    await surface.inspect({})
    await surface.beginRun({ runId: 'r1', attachmentIds: [] })
    const reports: unknown[] = []
    engine.recognized = () => void surface.endRun({ runId: 'r1' })
    const stopped = await surface.execute(
      {
        runId: 'r1',
        call: {
          id: 'c',
          name: 'image_apply',
          input: { ops: [{ op: 'recognizeText', addLayers: true }] },
        },
      } as never,
      { onProgress: (p) => reports.push(p) },
    )
    engine.recognized = () => {}
    expect(reports).toEqual([
      { done: 2, total: 10 },
      { done: 10, total: 10 },
    ])
    expect(stopped.ok).toBe(false)
    expect(doc.layers.length).toBe(1)
    expect(doc.history.size).toBe(0)
  })
})
