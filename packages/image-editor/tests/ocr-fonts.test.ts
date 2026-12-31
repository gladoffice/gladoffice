// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Recognize text's Identify font and Replace with editable text (docs/spec/image-editor.md,
// Recognize text), in the dialog and as recognizeText's identifyFonts and replace. The
// recognizer and the finder are stand-ins: the finder itself is packages/fonts' identify.test.ts.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoundFonts } from '@gladoffice/fonts/identify'
import type { OcrPass, OcrWord } from '@gladoffice/ocr'
import { applyImageOps, type ApplyEnv } from '../src/agent'
import { PictureDoc } from '../src/doc'
import OcrDialog from '../src/ocr/OcrDialog.svelte'
import type { Affine } from '../src/text/affine'
import type { TextSpec } from '../src/text/commit'
import type { ToolContext } from '../src/tools/context'
import { solid, stubBrowser } from './harness'
import { pick } from './pick'

const word = (text: string, x: number, line: number, high = 12): OcrWord => ({
  text,
  x0: x,
  y0: line * 30 + 4,
  x1: x + 30,
  y1: line * 30 + 4 + high,
  confidence: 90,
  block: 0,
  line,
})
const pass = (words: OcrWord[], rotation: OcrPass['rotation'] = 0): OcrPass => ({
  png: new Uint8Array(),
  width: 0,
  height: 0,
  rotation,
  words,
  score: 90,
})
const twoLines = () => pass([word('Garden', 10, 0), word('Party', 50, 0), word('Noon', 10, 1, 20)])

const match = (family: string, weight = 400) => ({ family, weight, italic: false, score: 0.9 })
const finder = {
  asked: [] as string[],
  languages: [] as (string | undefined)[],
  /** the lines, by their first word, that no font is found for */
  none: [] as string[],
  /** the lines that cannot be placed */
  lost: [] as string[],
  fail: false,
  turn: null as Affine | null,
}
const stub = {
  identifyFont: async (
    _picture: unknown,
    words: { text: string }[],
    options: { language?: string },
  ) => {
    finder.languages.push(options.language)
    finder.asked.push(words.map((w) => w.text).join(' '))
    if (finder.fail) throw new Error('offline')
    if (finder.none.includes(words[0]!.text)) return null
    return {
      matches: [match('Lato', 700), match('Hind')],
      color: '#142878',
      line: {},
    } as unknown as FoundFonts
  },
  placeText: async (_found: unknown, text: string) =>
    finder.lost.includes(text)
      ? null
      : { size: 20, x: 11, baseline: 30, ascent: 18, descent: 4, turn: finder.turn },
  inkMask: (im: { width: number }, box: readonly number[], _high: number, to: Uint8Array) => {
    for (let y = box[1]!; y < box[3]!; y++)
      to.fill(255, y * im.width + box[0]!, y * im.width + box[2]!)
  },
}
vi.mock('@gladoffice/fonts/identify', () => stub)
vi.mock('../src/ocr/engine', () => ({ recognize: async () => twoLines() }))
const committed: { spec: TextSpec; transform: Affine | undefined }[] = []
/** what happens while a text is drawn */
const drawing: { during?: (() => void) | undefined } = {}
const addText = async (doc: PictureDoc, spec: TextSpec, transform?: Affine) => {
  drawing.during?.()
  committed.push({ spec, transform })
  doc.addLayer(solid(doc.width, doc.height, [0, 0, 0, 0]), spec.value, 'text')
}
vi.mock('../src/text/commit', () => ({
  commitText: ({ doc }: { doc: PictureDoc }, spec: TextSpec, transform?: Affine) =>
    addText(doc, spec, transform),
}))
/** a ground that shows: everything filled is green */
const green: NonNullable<ApplyEnv['fill']> = async (picture) =>
  solid(picture.width, picture.height, [0, 200, 0, 255]).data
vi.mock('../src/patch', async (original) => {
  const real = await original<typeof import('../src/patch')>()
  return {
    ...real,
    fillSelection: ((p, mask, fill, ...rest) =>
      real.fillSelection(p, mask, fill ?? green, ...rest)) as typeof real.fillSelection,
  }
})

const picture = () => new PictureDoc(120, 80, solid(120, 80, [255, 255, 255, 255]))

beforeEach(() => {
  stubBrowser()
  Object.assign(finder, { asked: [], languages: [], none: [], lost: [], fail: false, turn: null })
  committed.length = 0
  drawing.during = undefined
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('recognizeText with fonts', () => {
  const run = (doc: PictureDoc, op: Record<string, unknown>, env: Partial<ApplyEnv> = {}) =>
    applyImageOps(doc, [{ op: 'recognizeText', ...op }], {
      ocr: async () => twoLines(),
      text: addText,
      fill: green,
      ...env,
    })

  it("identifyFonts gives each line's fonts and colour and changes nothing", async () => {
    const doc = picture()
    finder.none = ['Noon']
    const result = await run(doc, { identifyFonts: true }, { text: undefined as never })
    expect(result).toMatchObject({ changed: false })
    const summary = 'summary' in result ? result.summary[0]! : ''
    expect(JSON.parse(summary.slice(summary.indexOf('; lines: ') + 9))).toEqual([
      {
        text: 'Garden Party',
        box: [10, 4, 80, 16],
        block: 0,
        fonts: ['Lato 700', 'Hind 400'],
        color: '#142878',
      },
      { text: 'Noon', box: [10, 34, 40, 54], block: 0, fonts: [] },
    ])
    expect(doc.layers).toHaveLength(1)
  })

  it('replace repairs the ground and lays each line over it in its font, as one step', async () => {
    const doc = picture()
    const result = await run(doc, { replace: true })
    expect('summary' in result && result.summary[0]).toMatch(/replaced 2 of 2 line\(s\)/)
    expect(doc.layers.map((l) => l.name).slice(1)).toEqual([
      'Repaired ground',
      'Garden Party',
      'Noon',
    ])
    expect(committed[0]!.spec).toMatchObject({
      value: 'Garden Party',
      font: 'Lato',
      bold: true,
      size: 20,
      color: '#142878',
      x: 11,
    })
    // the line's baseline is where it was measured: 1.25 em of line, the rest shared above and below
    expect(committed[0]!.spec.y).toBeCloseTo(30 - 18 - (25 - 22) / 2, 5)
    expect(committed[0]!.transform).toBeUndefined()
    // filled where the ink was, clear elsewhere
    const at = (x: number, y: number) => [
      ...doc.layers[1]!.pixels.data.subarray((y * 120 + x) * 4, (y * 120 + x) * 4 + 4),
    ]
    expect(at(20, 10)).toEqual([0, 200, 0, 255])
    expect(at(100, 70)[3]).toBe(0)
    expect(doc.history.size).toBe(1)
    doc.undo()
    expect(doc.layers).toHaveLength(1)
  })

  it('a turned line keeps its turn, through a reading turned a quarter too', async () => {
    finder.turn = [0.8, 0.6, -0.6, 0.8, 5, 7]
    const doc = picture()
    await run(doc, { replace: true })
    expect(committed[0]!.transform).toEqual([0.8, 0.6, -0.6, 0.8, 5, 7])
    // read turned a quarter clockwise: its (x, y) is (y, 80 - x) in the picture
    committed.length = 0
    finder.turn = null
    await run(picture(), { replace: true }, { ocr: async () => pass([word('Up', 10, 0)], 1) })
    expect(committed[0]!.transform).toEqual([0, -1, 1, 0, 0, 80])
  })

  it('a line that cannot be placed keeps its ink, and nothing placed is refused', async () => {
    const doc = picture()
    finder.lost = ['Noon']
    const result = await run(doc, { replace: true })
    expect('summary' in result && result.summary[0]).toMatch(/replaced 1 of 2/)
    expect(doc.layers[1]!.pixels.data[(40 * 120 + 20) * 4 + 3]).toBe(0)
    finder.none = ['Garden', 'Noon']
    const other = picture()
    expect(await run(other, { replace: true })).toMatchObject({
      failure: { error: /no font was found/ },
    })
    expect(other.layers).toHaveLength(1)
  })

  it('replace in a picture without text, or on a transparent ground, is refused and writes nothing', async () => {
    const empty = { ocr: async () => pass([]) }
    expect(await run(picture(), { replace: true }, empty)).toMatchObject({
      failure: { error: /no text found/ },
    })
    expect(await run(picture(), {}, empty)).toMatchObject({ changed: false })
    const clear = new PictureDoc(120, 80, solid(120, 80, [0, 0, 0, 0]))
    expect(await run(clear, { replace: true })).toMatchObject({
      failure: { error: /transparent ground/ },
    })
    expect(clear.layers).toHaveLength(1)
  })

  it('replace leaves the lines read unsurely, and one as tall as the picture, and says which', async () => {
    const doc = picture()
    const words = [...twoLines().words, { ...word('Tata', 10, 2), confidence: 40 }]
    const result = await run(doc, { replace: true }, { ocr: async () => pass(words) })
    expect('summary' in result && result.summary[0]).toMatch(
      /replaced 2 of 3 line\(s\).*; left 1 of 3 line\(s\) that were read unsurely: \["Tata"\]/,
    )
    expect(committed.map((c) => c.spec.value)).toEqual(['Garden Party', 'Noon'])
    // a long word read surely outweighs a short one that was not
    const mixed = [word('Midsummer', 10, 0), { ...word('at', 60, 0), confidence: 30 }]
    expect(await run(picture(), { replace: true }, { ocr: async () => pass(mixed) })).toMatchObject(
      {
        changed: true,
      },
    )
    const other = picture()
    const tall = { ocr: async () => pass([word('ae', 10, 0, 70)]) }
    expect(await run(other, { replace: true }, tall)).toMatchObject({
      failure: { error: /nothing was replaced: left 1 of 1/ },
    })
    expect(other.layers).toHaveLength(1)
    // read turned a quarter, a line's height is across the picture
    const upright = { ocr: async () => pass([word('up', 10, 0, 70)], 1) }
    expect(await run(picture(), { replace: true }, upright)).toMatchObject({ changed: true })
  })

  it('a line read in the default language is compared in it', async () => {
    await run(picture(), { identifyFonts: true }, { ocrLanguage: 'jpn' })
    expect(finder.languages).toEqual(['jpn', 'jpn'])
  })

  it('refuses replace with addLayers, and more lines than fonts are found for at once', async () => {
    expect(await run(picture(), { replace: true, addLayers: true })).toMatchObject({
      failure: { error: /not both/ },
    })
    const many = pass(Array.from({ length: 31 }, (_, i) => word('Line', 0, i)))
    expect(await run(picture(), { identifyFonts: true }, { ocr: async () => many })).toMatchObject({
      failure: { error: /at most 30/ },
    })
    expect(finder.asked).toEqual([])
  })
})

describe('the dialog', () => {
  async function opened(doc = picture()) {
    const cancel = new AbortController()
    const ctx = {
      doc,
      lang: 'en',
      version: 0,
      hold: () => {},
      release: () => {},
      cancellable: () => cancel.signal,
      notice: () => {},
      percent: (share: number) => `${Math.round(share * 100)}%`,
      t: (key: string) => key,
      enqueue: (command: () => unknown) => Promise.resolve(command()),
    } as unknown as ToolContext
    const view = render(OcrDialog, {
      props: { ctx, close: vi.fn(), style: { font: 'Arial', bold: false, color: '#000000' } },
    })
    const $ = <T extends Element = HTMLElement>(selector: string) =>
      view.container.querySelector<T>(selector)
    await fireEvent.click($('[data-pe-ocr-recognise]')!)
    await waitFor(() => expect($('[data-pe-ocr-identify]')).not.toBeNull())
    return { $, doc, view, ctx, stop: () => cancel.abort() }
  }

  it('Identify font lists the closest fonts of the tallest line with a sample of its word', async () => {
    const { $, view } = await opened()
    await fireEvent.click($('[data-pe-ocr-identify]')!)
    await waitFor(() => expect($('[data-pe-ocr-font="Lato"]')).not.toBeNull())
    expect(finder.asked).toEqual(['Noon'])
    const sample = $('[data-pe-ocr-font="Lato"] .pe-ocr-sample')!
    expect(sample.textContent).toBe('Noon')
    expect(sample.style.fontFamily).toContain('Lato')
    expect(view.container.querySelectorAll('[data-pe-ocr-font]')).toHaveLength(2)
    expect($<HTMLInputElement>('[data-pe-ocr-font="Lato"] input')!.checked).toBe(true)
  })

  it('Replace with editable text puts the chosen font over the repaired ground, one undo step', async () => {
    const { $, doc, view, ctx } = await opened()
    pick($('[data-pe-ocr-line]'), '0')
    await fireEvent.click($('[data-pe-ocr-identify]')!)
    await waitFor(() => expect($('[data-pe-ocr-font="Hind"]')).not.toBeNull())
    await fireEvent.click($('[data-pe-ocr-font="Hind"] input')!)
    await fireEvent.click($('[data-pe-ocr-replace]')!)
    await waitFor(() => expect(doc.layers).toHaveLength(3))
    expect(finder.asked).toEqual(['Garden Party'])
    expect(committed.map((c) => [c.spec.value, c.spec.font, c.spec.bold])).toEqual([
      ['Garden Party', 'Hind', false],
    ])
    expect(doc.history.size).toBe(1)
    // the same line is not laid twice; the other one still can be
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-ocr-replace]')!.disabled).toBe(true))
    pick($('[data-pe-ocr-line]'), '1')
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-ocr-replace]')!.disabled).toBe(false))
    // undone, it can be laid in another font
    pick($('[data-pe-ocr-line]'), '0')
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-ocr-replace]')!.disabled).toBe(true))
    doc.undo()
    await view.rerender({ ctx: { ...ctx, version: 1 } as ToolContext })
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-ocr-replace]')!.disabled).toBe(false))
  })

  it('Replace in a picture changed since it was read asks to recognize again', async () => {
    const { $, doc } = await opened()
    doc.addLayer(solid(120, 80, [0, 0, 0, 0]), 'moved', 'text')
    await fireEvent.click($('[data-pe-ocr-replace]')!)
    await waitFor(() =>
      expect($('[data-pe-ocr-font-message]')!.textContent).toMatch(/picture has changed/),
    )
    expect(doc.layers).toHaveLength(2)
    // back as it was read, it is replaced
    doc.undo()
    await fireEvent.click($('[data-pe-ocr-replace]')!)
    await waitFor(() => expect(doc.layers).toHaveLength(3))
  })

  it('Cancel while a text is drawn leaves the picture as it was', async () => {
    const { $, doc, stop } = await opened()
    drawing.during = stop
    await fireEvent.click($('[data-pe-ocr-replace]')!)
    await waitFor(() => expect(committed).toHaveLength(1))
    await waitFor(() => expect(doc.layers).toHaveLength(1))
    expect(doc.history.size).toBe(0)
  })

  it('says when no font is near or the fonts cannot be had, changing nothing', async () => {
    finder.none = ['Noon']
    const { $, doc } = await opened()
    await fireEvent.click($('[data-pe-ocr-replace]')!)
    await waitFor(() =>
      expect($('[data-pe-ocr-font-message]')!.textContent).toBe('No similar font was found.'),
    )
    finder.fail = true
    pick($('[data-pe-ocr-line]'), '0')
    await fireEvent.click($('[data-pe-ocr-identify]')!)
    await waitFor(() =>
      expect($('[data-pe-ocr-font-message]')!.textContent).toMatch(/could not be compared/),
    )
    expect(doc.layers).toHaveLength(1)
  })
})
