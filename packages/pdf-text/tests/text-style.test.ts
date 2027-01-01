// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// CSS that changes how text shows, read from the page and drawn as PDF text (src/words.ts,
// src/pdf.ts; docs/spec/docs-pdf-export.md, Pages).
import { PDFDocument } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawWords, embedFaces, loadFontkit, readWords, type FaceSource, type Word } from '../src'
import { layOut, localLoader, pageOperators, pdfText, subset } from './helpers'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const face: FaceSource = { url: '/LiberationSans-Regular.ttf', bold: false, italic: false }
const text = 'color: rgb(0, 0, 0); font-size: 10px; overflow-x: visible; overflow-y: visible'

/** Reads the words of `html` (the page is 400 × 100 px) and draws them at 0.75 pt a px. */
async function exportPage(html: string) {
  document.body.innerHTML = `<div id="page" data-rect="0,0,400,100" style="${text}">${html}</div>`
  const words = await readWords(document.getElementById('page')!, () => [face], localLoader)
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(await loadFontkit())
  const page = pdf.addPage([300, 75])
  const faces = await embedFaces(pdf, words, localLoader, subset)
  await drawWords(page, words, 0.75, faces)
  const bytes = await pdf.save()
  return { words, faces, text: await pdfText(bytes), ops: await pageOperators(bytes) }
}

/** Client rects per character offset of `id`'s text, as Chromium reports them. */
function rectsOf(boxes: Record<string, [number, number, number][][]>): void {
  Range.prototype.getClientRects = function (this: Range) {
    const id = (this.startContainer.parentElement as HTMLElement).id
    return boxes[id]![this.startOffset]!.map(([left, top, width]) => ({
      x: left,
      y: top,
      left,
      top,
      width,
      height: 12,
      right: left + width,
      bottom: top + 12,
    })) as unknown as DOMRectList
  }
}

const sizes = (words: Word[]) => words.map((word) => [word.text, word.size])

describe('Export PDF text styles', () => {
  it('a word in a fallback face stands on the baseline of its own font', async () => {
    layOut()
    document.body.innerHTML = `<div id="page" data-rect="0,0,400,100" style="${text}"><span data-rect="0,0,50,12">Hindi</span></div>`
    const page = document.getElementById('page')!
    const own = { ...face, url: '/own.ttf' }
    const load = async (source: FaceSource) =>
      source === own
        ? { bytes: new Uint8Array(), has: () => false, baseline: 0.78 }
        : { bytes: new Uint8Array(), has: () => true, baseline: 0.7 }
    const [plain] = await readWords(
      page,
      () => [own, face],
      load,
      () => {},
    )
    expect(plain!.baseline).toBeUndefined()
    const [word] = await readWords(
      page,
      () => [own, { ...face, fallback: true }],
      load,
      () => {},
    )
    expect(word!.baseline).toBe(0.78)
  })

  it('a slide chart label is searchable in the PDF and absent from the picture', async () => {
    layOut()
    const { words, text: drawn } = await exportPage(
      `<div data-chart data-rect="0,0,200,80"><svg data-rect="0,0,200,80">` +
        `<text data-rect="10,20,50,12" style="${text}; fill: rgb(0, 0, 255)">North</text></svg></div>`,
    )
    expect(drawn).toBe('North')
    expect(words[0]).toMatchObject({ x: 10, top: 20, color: [0, 0, 1, 1] })
    expect(document.querySelector('text')!.style.visibility).toBe('hidden')
  })

  it('All caps and small caps text is drawn in the case the page shows', async () => {
    layOut()
    const { words, text: drawn } = await exportPage(
      `<span data-rect="0,0,70,12" style="${text}; text-transform: uppercase">Heading</span>` +
        `<span lang="tr" data-rect="100,0,80,12" style="${text}; text-transform: uppercase">istanbul</span>` +
        `<span data-rect="200,0,50,12" style="${text}; font-variant-caps: small-caps">Small</span>`,
    )
    expect(drawn).toContain('HEADING')
    expect(drawn).toContain('İSTANBUL')
    // small caps: lowercase letters are capitals at the browser's 70% size
    expect(sizes(words).slice(2)).toEqual([
      ['S', 10],
      ['MALL', 7],
    ])
    expect(words.at(-1)!.x).toBe(210)
  })

  it('capitalized and lowercase text is drawn in the case the page shows', async () => {
    layOut()
    const { words } = await exportPage(
      `<span data-rect="0,0,110,12" style="${text}; text-transform: capitalize">don't stop</span>` +
        `<br><span lang="tr" data-rect="120,0,80,12" style="${text}; text-transform: capitalize">istanbul</span>` +
        `<br><span data-rect="220,0,50,12" style="${text}; text-transform: lowercase">LOUD</span>`,
    )
    expect(words.map((word) => word.text.trim()).filter(Boolean)).toEqual([
      "Don't",
      'Stop',
      'İstanbul',
      'loud',
    ])
    expect(words.at(-1)).toMatchObject({ x: 220, width: 40, size: 10 })
  })

  it('letter spacing is drawn as character spacing, not as wider glyphs', async () => {
    layOut()
    const { faces, ops } = await exportPage(
      `<span data-rect="0,0,60,12" style="${text}; letter-spacing: 2px">Spaced</span>`,
    )
    // 2 px is 1.5 pt after every character; the glyphs keep their own width
    expect(ops).toMatch(/^1\.5 Tc$/m)
    const natural = faces.get(face.url)!.font.widthOfTextAtSize('Spaced', 7.5)
    const squeeze = Number(/^(\S+) Tz$/m.exec(ops)![1])
    expect(squeeze).toBeCloseTo((60 * 0.75 * 100) / (natural + 6 * 1.5), 3)
  })

  const chinese: FaceSource = { ...face, url: '/NotoSansSC-Test.ttf' }
  /** Draws one word of Chinese, 10 px letters at 0.75 pt a px. */
  async function drawn(word: Partial<Word>): Promise<string> {
    const words = [
      { top: 0, height: 12, size: 10, color: [0, 0, 0, 1], face: chinese, clip: null, ...word },
    ] as Word[]
    const pdf = await PDFDocument.create()
    pdf.registerFontkit(await loadFontkit())
    const page = pdf.addPage([300, 75])
    await drawWords(page, words, 0.75, await embedFaces(pdf, words, localLoader, subset))
    return pageOperators(await pdf.save())
  }

  it('a full-width mark the browser trimmed to half its square keeps its shape', async () => {
    // Chromium's text-spacing-trim: the blank half goes, the ink stays as it is
    rectsOf({ line: [[[0, 0, 10]], [[10, 0, 5]], [[15, 0, 10]], [[25, 0, 5]], [[30, 0, 10]]] })
    document.body.innerHTML = `<p id="line" style="${text}">你（文）好</p>`
    const load = async () => ({ bytes: new Uint8Array(), has: () => true, baseline: 0.8 })
    const page = document.body.firstElementChild as HTMLElement
    vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 100))
    const words = await readWords(page, () => [chinese], load)
    expect(words.map((word) => [word.text, word.x, word.width, word.fit])).toEqual([
      ['你', 0, 10, undefined],
      ['（', 10, 5, 'start'],
      ['文', 15, 10, undefined],
      ['）', 25, 5, 'end'],
      ['好', 30, 10, undefined],
    ])
    const closing = await drawn({ text: '。', x: 20, width: 5, fit: 'end' })
    expect(closing).toMatch(/^100 Tz$/m)
    expect(closing).toMatch(/^1 0 0 1 15 \S+ Tm$/m)
    // an opening mark's ink is in the right half: its square starts half a letter earlier
    const opening = await drawn({ text: '。', x: 20, width: 5, fit: 'start' })
    expect(opening).toMatch(/^100 Tz$/m)
    expect(opening).toMatch(/^1 0 0 1 11\.25 \S+ Tm$/m)
  })

  it('a Latin quote for a full-width one stands where the page shows its ink', async () => {
    rectsOf({
      line: [
        [[0, 0, 10]],
        [[10, 0, 10]],
        [[20, 0, 10]],
        // half a square as Chromium rounds it at 11 pt
        [[30, 0, 5.6]],
        [[36, 0, 3.3]],
        [[39, 0, 5]],
      ],
    })
    document.body.innerHTML = `<p id="line" style="${text}">说“好”“a</p>`
    const load = async () => ({ bytes: new Uint8Array(), has: () => true, baseline: 0.8 })
    const page = document.body.firstElementChild as HTMLElement
    vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 100))
    const words = await readWords(page, () => [chinese], load)
    expect(words.map((word) => [word.text, word.fit])).toEqual([
      ['说', undefined],
      ['“', 'start'],
      ['好', undefined],
      ['”', 'end'],
      // a quote of a Latin font stays in its word
      ['“a', undefined],
    ])
    // Liberation Sans' quotes are a third of an em: 2.5 of the square's 7.5 pt
    const opening = await drawn({ text: '“', x: 10, width: 10, fit: 'start', face })
    expect(opening).toMatch(/^100 Tz$/m)
    expect(opening).toMatch(/^1 0 0 1 12\.5\d* \S+ Tm$/m)
    const closing = await drawn({ text: '”', x: 20, width: 12, fit: 'end', face })
    expect(closing).toMatch(/^100 Tz$/m)
    expect(closing).toMatch(/^1 0 0 1 15 \S+ Tm$/m)
    // the gap of a justified line is after the square, not in it
    const justified = await drawn({ text: '“', x: 10, width: 12, fit: 'start', face })
    expect(justified).toMatch(/^1 0 0 1 12\.5\d* \S+ Tm$/m)
  })

  it('justified Chinese has its room between the letters, not in wider letters', async () => {
    rectsOf({ line: [[[0, 0, 12]], [[12, 0, 12]], [[24, 0, 10]]] })
    document.body.innerHTML = `<p id="line" style="${text}">你好文</p>`
    const load = async () => ({ bytes: new Uint8Array(), has: () => true, baseline: 0.8 })
    const page = document.body.firstElementChild as HTMLElement
    vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 100))
    const words = await readWords(page, () => [chinese], load)
    expect(words.map((word) => [word.text, word.width, word.fit])).toEqual([
      ['你好', 24, 'gap'],
      ['文', 10, undefined],
    ])
    const ops = await drawn({ text: '你好', x: 0, width: 24, fit: 'gap' })
    expect(ops).toMatch(/^100 Tz$/m)
    expect(ops).toMatch(/^1\.5 Tc$/m)
  })

  it('the picture keeps the emphasis marks of text it hides', async () => {
    layOut()
    document.body.innerHTML = `<p data-rect="0,0,400,100" style="${text}"><span data-rect="0,0,20,12" style="${text}; color: rgb(255, 0, 0); text-emphasis: filled dot">你好</span></p>`
    const load = async () => ({ bytes: new Uint8Array(), has: () => true, baseline: 0.8 })
    await readWords(document.querySelector('p')!, () => [chinese], load)
    const hidden = document.querySelector('span span')!
    expect(hidden.getAttribute('style')).toContain('text-emphasis-color:rgb(255, 0, 0)')
  })

  it('text fill and outline colours are drawn, hollow outline text stays hollow', async () => {
    layOut()
    const stroke = '-webkit-text-stroke-width: 0.5px; -webkit-text-stroke-color: rgb(0, 0, 255)'
    const {
      words,
      ops,
      text: drawn,
    } = await exportPage(
      `<span id="fill" data-rect="0,0,40,12" style="${text}; -webkit-text-fill-color: rgb(255, 0, 0)">Fill</span>` +
        `<span data-rect="100,0,60,12" style="${text}; -webkit-text-fill-color: rgba(0, 0, 0, 0); ${stroke}">Hollow</span>` +
        `<span data-rect="200,0,70,12" style="${text}; -webkit-text-fill-color: rgb(0, 128, 0); ${stroke}">WordArt</span>`,
    )
    expect(drawn).toContain('Hollow')
    expect(words.map((word) => word.color)).toEqual([
      [1, 0, 0, 1],
      [0, 0, 0, 0],
      [0, 128 / 255, 0, 1],
    ])
    const blocks = ops.split(/^Q$/m)
    expect(blocks[0]).toMatch(/^1 0 0 rg$/m)
    expect(blocks[0]).not.toMatch(/ Tr$/m)
    // stroke only (Tr 1) and fill then stroke (Tr 2), 0.5 px wide in the stroke colour
    for (const [block, mode] of [
      [blocks[1]!, 1],
      [blocks[2]!, 2],
    ] as const) {
      expect(block).toMatch(new RegExp(`^${mode} Tr$`, 'm'))
      expect(block).toMatch(/^0 0 1 RG$/m)
      expect(block).toMatch(/^0\.375 w$/m)
    }
    // the picture loses the stroke as well as the fill of the text drawn in the PDF
    expect(document.getElementById('fill')!.firstElementChild!.getAttribute('style')).toContain(
      '-webkit-text-stroke-color:transparent',
    )
  })

  it('a hyphen drawn at an automatic or soft-hyphen line break stays in the PDF text', async () => {
    // Chromium (hyphens: auto, "Dampf-|schiff"): the last letter before the break and the
    // first letter after it both report the hyphen's box at the end of the line above
    const hyphen: [number, number, number] = [50, 0, 6]
    const line = (from: number, count: number, top: number) =>
      Array.from({ length: count }, (_, i): [number, number, number][] => [
        [from + i * 10, top, 10],
      ])
    // soft hyphen ("exam&shy;|ple"): the soft hyphen itself has the hyphen's box at a break
    const shy: [number, number, number] = [40, 0, 6]
    rectsOf({
      auto: [...line(0, 4, 0), [[40, 0, 10], hyphen], [hyphen, [0, 12, 10]], ...line(10, 5, 12)],
      soft: [...line(0, 4, 0), [[40, 0, 0], shy], [shy, [0, 12, 10]], ...line(10, 2, 12)],
    })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ left: 0, top: 0, right: 400, bottom: 100, width: 400, height: 100 }) as DOMRect,
    )
    const { words, text: drawn } = await exportPage(
      `<p id="auto" lang="de" style="${text}; hyphens: auto">Dampfschiff</p>` +
        `<p id="soft" style="${text}">exam&shy;ple</p>`,
    )
    expect(words.map((word) => [word.text, word.x, word.top, word.width])).toEqual([
      ['Dampf-', 0, 0, 56],
      ['schiff', 0, 12, 60],
      ['exam-', 0, 0, 46],
      ['ple', 0, 12, 30],
    ])
    expect(drawn).toContain('Dampf-')
    expect(drawn).toContain('exam-')
  })

  it("a parent's opacity fades its text, and fully transparent text is not drawn", async () => {
    layOut()
    const { words, ops } = await exportPage(
      `<div data-rect="0,0,100,12" style="${text}; opacity: 0.5">` +
        `<span data-rect="0,0,50,12" style="${text}; color: rgba(0, 0, 0, 0.5)">Faded</span></div>` +
        `<div data-rect="100,0,100,12" style="${text}; opacity: 0">` +
        `<span data-rect="100,0,40,12" style="${text}">Gone</span></div>`,
    )
    expect(words.map((word) => [word.text, word.color[3]])).toEqual([['Faded', 0.25]])
    expect(ops).toMatch(/ gs$/m)
  })
})
