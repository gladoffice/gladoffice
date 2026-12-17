// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Recognize text (docs/spec/image-editor.md, Recognize text): the Image menu's row, the dialog's
// language, area, states, Copy and Cancel, and the text layers' placement. The engine is a
// stub: no tesseract.js and no tessdata are ever loaded here.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OcrPass, OcrWord } from '@gladoffice/ocr'
import { OCR_LANGUAGE_KEY } from '@gladoffice/i18n/ocr-languages'
import { PictureDoc } from '../src/doc'
import { ocrArea } from '../src/ocr/area'
import { lineSpec, linesOf, textOf, unturn } from '../src/ocr/lines'
import OcrDialog from '../src/ocr/OcrDialog.svelte'
import type { ToolContext } from '../src/tools/context'
import { boxMask, clickMenu, found, mountEditor, solid, stubBrowser } from './harness'
import { entries, pick } from './pick'

const word = (text: string, line: number, [x0, y0, x1, y1]: number[], block = 0): OcrWord => ({
  text,
  line,
  block,
  x0: x0!,
  y0: y0!,
  x1: x1!,
  y1: y1!,
  confidence: 90,
})
const pass = (words: OcrWord[], rotation: OcrPass['rotation'] = 0): OcrPass => ({
  png: new Uint8Array(),
  width: 40,
  height: 30,
  rotation,
  words,
  score: 90,
})

/** the stub engine: what it was asked, and the pass it answers with (or a hold until released or aborted) */
const twoBlocks = () =>
  pass([
    word('Hello', 0, [2, 3, 14, 15]),
    word('world', 0, [16, 3, 30, 15]),
    word('Next', 1, [2, 20, 14, 26], 1),
  ])
const engine = {
  calls: [] as { langs: string[]; width: number; height: number; signal: AbortSignal }[],
  answer: twoBlocks(),
  fail: false,
  hold: false,
  release: () => {},
}
vi.mock('../src/ocr/engine', () => ({
  recognize: async (
    pixels: { width: number; height: number },
    langs: string[],
    signal: AbortSignal,
    progress: (share: number) => void,
  ) => {
    engine.calls.push({ langs, width: pixels.width, height: pixels.height, signal })
    progress(0.4)
    if (engine.hold)
      await new Promise<void>((resolve, reject) => {
        engine.release = resolve
        signal.addEventListener('abort', () => reject(signal.reason))
      })
    if (engine.fail) throw new Error('offline')
    return engine.answer
  },
}))

/** a 2D context whose getImageData answers the size asked for (a text layer's picture) */
function canvasStub() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    return new Proxy(
      {
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
      },
      {
        get: (target, key: string) =>
          key in target
            ? target[key as 'getImageData']
            : () => ({ data: new Uint8ClampedArray(4) }),
        set: () => true,
      },
    ) as never
  } as never)
}

/** the dialog alone on a fake editor context in UI language `lang` */
function dialog(lang = 'en', doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))) {
  const state = { busy: false, notice: '' }
  const ctx = {
    doc,
    lang,
    version: 0,
    get busy() {
      return state.busy
    },
    hold() {
      state.busy = true
    },
    release() {
      state.busy = false
    },
    cancellable: () => new AbortController().signal,
    notice: (message: string) => (state.notice = message),
    percent: (share: number) => `${Math.round(share * 100)}%`,
    t: (key: string) => ({ close: 'Close', copy: 'Copy' })[key] ?? key,
  } as unknown as ToolContext
  const close = vi.fn()
  const result = render(OcrDialog, {
    props: { ctx, close, style: { font: 'Arial', bold: false, color: '#000000' } },
  })
  const $ = <T extends Element = HTMLElement>(selector: string) =>
    result.container.querySelector<T>(selector)
  return { $, ctx, close, state, ...result }
}

beforeEach(() => {
  stubBrowser()
  localStorage.removeItem(OCR_LANGUAGE_KEY)
  engine.calls = []
  engine.hold = false
  engine.fail = false
  engine.answer = twoBlocks()
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('Recognize text', () => {
  it('the Image menu has Recognize text after Remove background', async () => {
    const { $ } = mountEditor()
    await clickMenu($, 'image')
    const rows = [
      ...document.querySelectorAll<HTMLElement>('[data-pe-menu="image"] [data-command]'),
    ].map((r) => r.dataset.command)
    // then Pixel art, in a group of its own (Pixel art)
    expect(rows.at(-1)).toBe('image.image.pixel-art')
    expect(rows.at(-2)).toBe('image.image.recognise-text')
    expect(rows.at(-3)).toBe('image.image.remove-background')
    expect($('[data-pe-recognise-text]')!.textContent).toContain('Recognize text (OCR)…')
    await fireEvent.click($('[data-pe-recognise-text]')!)
    // the dialog sits beside the canvas, like the other Image-menu dialogs
    const box = await found($, '[data-pe-dialog] [data-pe-ocr]')
    expect(box.textContent).toContain('Recognize text')
    expect(box.querySelector('[data-pe-ocr-area]')!.textContent).toBe('Whole image')
  })

  it('recognize text starts in the remembered language, else the UI language, with English', async () => {
    const french = dialog('fr')
    expect(french.$<HTMLSelectElement>('[data-pe-ocr-language]')!.value).toBe('fra')
    // no choice is needed before Recognize
    await fireEvent.click(french.$('[data-pe-ocr-recognise]')!)
    await waitFor(() => expect(engine.calls).toHaveLength(1))
    expect(engine.calls[0]!.langs).toEqual(['fra', 'eng'])
    french.unmount()
    // a language remembered by either OCR dialog wins over the UI language
    localStorage.setItem(OCR_LANGUAGE_KEY, 'jpn')
    const remembered = dialog('fr')
    expect(remembered.$<HTMLSelectElement>('[data-pe-ocr-language]')!.value).toBe('jpn')
    await fireEvent.click(remembered.$('[data-pe-ocr-recognise]')!)
    await waitFor(() => expect(engine.calls).toHaveLength(2))
    expect(engine.calls[1]!.langs).toEqual(['jpn', 'eng'])
    remembered.unmount()
    localStorage.removeItem(OCR_LANGUAGE_KEY)
    // English alone for English
    const english = dialog('en')
    await fireEvent.click(english.$('[data-pe-ocr-recognise]')!)
    await waitFor(() => expect(engine.calls).toHaveLength(3))
    expect(engine.calls[2]!.langs).toEqual(['eng'])
  })

  it('Enter on the closed language field reads the text, as on a select; Enter in its open list picks', async () => {
    const box = dialog('en')
    const field = box.$<HTMLElement>('[data-pe-ocr-language]')!
    // the open list: Enter on a row is the list's (a pick), no reading
    field.click()
    flushSync()
    const row = box.$<HTMLElement>('[role="option"][data-value="deu"]')!
    expect(await fireEvent.keyDown(row, { key: 'Enter' })).toBe(true)
    row.click()
    flushSync()
    expect(field.getAttribute('aria-expanded')).toBe('false')
    expect(engine.calls).toHaveLength(0)
    // the closed field: Enter reads, and the list stays closed
    expect(await fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
    await waitFor(() => expect(engine.calls).toHaveLength(1))
    expect(engine.calls[0]!.langs).toEqual(['deu', 'eng'])
    expect(field.getAttribute('aria-expanded')).toBe('false')
  })

  it('a language chosen in the dialog is remembered for both OCR dialogs', async () => {
    const first = dialog('en')
    pick(first.$('[data-pe-ocr-language]'), 'deu')
    expect(localStorage.getItem(OCR_LANGUAGE_KEY)).toBe('deu')
    first.unmount()
    const next = dialog('en')
    expect(next.$<HTMLButtonElement>('[data-pe-ocr-language]')!.value).toBe('deu')
    // 21 languages, by their own names
    expect(entries(next.$('[data-pe-ocr-language]'))).toHaveLength(21)
  })

  it("recognize text reads the selection's box with the outside whitened, else the whole picture", () => {
    // a half-transparent red picture: read on white
    const doc = new PictureDoc(10, 8, solid(10, 8, [255, 0, 0, 128]))
    const whole = ocrArea(doc)
    expect(whole.selection).toBe(false)
    expect(whole.box).toEqual([0, 0, 10, 8])
    expect([...whole.pixels.data.slice(0, 4)]).toEqual([255, 127, 127, 255])
    // an L-shaped selection: its box is read, the corner outside it is white
    const mask = boxMask(10, 8, [2, 2, 6, 4])
    mask.fill(255, 4 * 10 + 2, 4 * 10 + 4)
    doc.selection = mask
    const area = ocrArea(doc)
    expect(area.selection).toBe(true)
    expect(area.box).toEqual([2, 2, 6, 5])
    expect([area.pixels.width, area.pixels.height]).toEqual([4, 3])
    const at = (x: number, y: number) => [
      ...area.pixels.data.slice((y * 4 + x) * 4, (y * 4 + x) * 4 + 4),
    ]
    expect(at(0, 2)).toEqual([255, 127, 127, 255])
    expect(at(3, 2)).toEqual([255, 255, 255, 255])
    // an empty selection reads the whole picture
    doc.selection = new Uint8Array(80)
    expect(ocrArea(doc).box).toEqual([0, 0, 10, 8])
  })

  it('recognize text shows the text and Copy copies all of it', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const { $, state } = dialog()
    expect($('[data-pe-ocr-copy]')).toBeNull()
    await fireEvent.click($('[data-pe-ocr-recognise]')!)
    const text = await waitFor(() => {
      const found = $<HTMLTextAreaElement>('[data-pe-ocr-text]')
      if (!found) throw new Error('no text yet')
      return found
    })
    // lines in reading order, a blank line between blocks
    expect(text.value).toBe('Hello world\n\nNext')
    expect(text.readOnly).toBe(true)
    expect(state.busy).toBe(false)
    expect(state.notice).toBe('')
    await fireEvent.click($('[data-pe-ocr-copy]')!)
    expect(writeText).toHaveBeenCalledWith('Hello world\n\nNext')
    await waitFor(() => expect($('[data-pe-ocr-copy]')!.textContent).toBe('Copied'))
  })

  it('recognize text says when nothing was found', async () => {
    engine.answer = pass([])
    const { $ } = dialog()
    await fireEvent.click($('[data-pe-ocr-recognise]')!)
    await waitFor(() => expect($('[data-pe-ocr-nothing]')!.textContent).toBe('No text was found.'))
    expect($('[data-pe-ocr-copy]')).toBeNull()
    expect($('[data-pe-ocr-add]')).toBeNull()
  })

  it('a failed recognition says so in the dialog', async () => {
    const { $ } = dialog()
    engine.fail = true
    await fireEvent.click($('[data-pe-ocr-recognise]')!)
    await waitFor(() => expect($('[data-pe-ocr-failed]')).not.toBeNull())
    expect($('[data-pe-ocr-text]')).toBeNull()
  })

  it('Cancel stops recognition and changes nothing', async () => {
    engine.hold = true
    const { doc, $ } = mountEditor()
    const before = new Uint8ClampedArray(doc.layer.pixels.data)
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-recognise-text]')!)
    await fireEvent.click(await found($, '[data-pe-ocr-recognise]'))
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Recognizing text… 40%'))
    expect($<HTMLButtonElement>('[data-pe-ocr-recognise]')!.disabled).toBe(true)
    await fireEvent.click($('[data-pe-long-cancel]')!)
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect(engine.calls[0]!.signal.aborted).toBe(true)
    expect($('[data-pe-ocr-text]')).toBeNull()
    expect($<HTMLButtonElement>('[data-pe-ocr-recognise]')!.disabled).toBe(false)
    expect(doc.history.steps).toEqual([])
    expect(doc.layers).toHaveLength(1)
    expect(doc.layer.pixels.data).toEqual(before)
  })

  it('closing the dialog stops a recognition under way', async () => {
    engine.hold = true
    const { $, close, state } = dialog()
    await fireEvent.click($('[data-pe-ocr-recognise]')!)
    await waitFor(() => expect(engine.calls).toHaveLength(1))
    await fireEvent.click($('[data-pe-dialog-close]')!)
    expect(close).toHaveBeenCalled()
    expect(engine.calls[0]!.signal.aborted).toBe(true)
    await waitFor(() => expect(state.busy).toBe(false))
  })

  it('text lines map back from a turned reading', () => {
    // a 40 × 30 area read turned a quarter clockwise (30 × 40): the read point (30, 0), the
    // turned image's top-right corner, is the area's bottom-right corner
    expect(unturn(30, 0, 1, 40, 30)).toEqual([0, 0])
    expect(unturn(0, 0, 1, 40, 30)).toEqual([0, 30])
    expect(unturn(0, 0, 2, 40, 30)).toEqual([40, 30])
    expect(unturn(0, 0, 3, 40, 30)).toEqual([40, 0])
    expect(unturn(5, 7, 0, 40, 30)).toEqual([5, 7])
    // a line read across the turned image stands up in the area; its size comes from its height as read
    const [line] = linesOf([word('Up', 0, [2, 4, 22, 14])], 1, 40, 30, [100, 200])
    expect(line!.box).toEqual([104, 208, 114, 228])
    expect(line!.thickness).toBe(10)
  })

  it("text layers sit at the lines' boxes with a size from their height", () => {
    const lines = linesOf(
      [
        word('日本', 0, [10.4, 20.6, 40, 44]),
        word('語', 0, [42, 20, 54, 44]),
        word('Hi', 1, [10, 50, 20, 53]),
        word('there', 1, [22, 50, 40, 53]),
      ],
      0,
      100,
      100,
      [5, 6],
    )
    // no space between words of an unspaced script
    expect(lines.map((l) => l.text)).toEqual(['日本語', 'Hi there'])
    expect(textOf(lines)).toBe('日本語\nHi there')
    const style = { font: 'Noto Sans', bold: true, color: '#112233' }
    expect(lineSpec(lines[0]!, style)).toEqual({
      x: 15,
      y: 26,
      value: '日本語',
      size: 20,
      font: 'Noto Sans',
      bold: true,
      color: '#112233',
      box: { extra: {}, css: '' },
    })
    // at least 6 px
    expect(lineSpec(lines[1]!, style).size).toBe(6)
  })

  it('Add as text layers adds one text layer per line in one undo step', async () => {
    canvasStub()
    const { edit, doc, $ } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [10, 5, 40, 30])))
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-recognise-text]')!)
    expect((await found($, '[data-pe-ocr-area]')).textContent).toBe('Selection')
    await fireEvent.click($('[data-pe-ocr-recognise]')!)
    // the selection's box is read
    await waitFor(() => expect(engine.calls).toHaveLength(1))
    expect([engine.calls[0]!.width, engine.calls[0]!.height]).toEqual([30, 25])
    await fireEvent.click(await found($, '[data-pe-ocr-add]'))
    await waitFor(() => expect(doc.layers).toHaveLength(3))
    expect(doc.layers.slice(1).map((l) => l.text?.spec.value)).toEqual(['Hello world', 'Next'])
    // placed where the lines were found, offset by the selection's box
    expect(doc.layers[1]!.text!.spec).toMatchObject({ x: 12, y: 8, size: 10 })
    expect(doc.layers[2]!.text!.spec).toMatchObject({ x: 12, y: 25, size: 6 })
    expect(doc.history.steps.map((s) => s.label)).toEqual(['text'])
    // the dialog closes; one undo takes every line away
    await waitFor(() => expect($('[data-pe-ocr]')).toBeNull())
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(1)
  })

  it('Add as text layers refuses layers that would take more memory than the bound, saying why', async () => {
    // a 1000 × 1000 layer is about 3.8 MB: 140 lines would take 535 MB, more than 512 MB
    const doc = new PictureDoc(1000, 1000, solid(1000, 1000, [255, 255, 255, 255]))
    engine.answer = pass(
      Array.from({ length: 140 }, (_, i) => word(`Line ${i}`, i, [2, i * 7, 30, i * 7 + 5])),
    )
    const { $, close } = dialog('en', doc)
    await fireEvent.click($('[data-pe-ocr-recognise]')!)
    await fireEvent.click(await found($, '[data-pe-ocr-add]'))
    expect((await found($, '[data-pe-ocr-too-many]')).textContent).toBe(
      '140 text layers would take 535 MB, more than 512 MB. Select fewer lines and recognize again, or copy the text.',
    )
    expect(doc.layers).toHaveLength(1)
    expect(close).not.toHaveBeenCalled()
  })
})
