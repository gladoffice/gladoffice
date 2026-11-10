// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The DOM side of a page export (src/words.ts, src/picture.ts). jsdom has no layout and
// no canvas, so element boxes come from `data-rect` and the canvas is a recording fake.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pagePicture, readWords, type FaceSource, type LoadedFace } from '../src'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/** `data-rect="x,y,w,h"` as the element's layout box. */
function rectOf(element: Element | null): DOMRect {
  const [x, y, width, height] = (element?.getAttribute('data-rect') ?? '0,0,0,0')
    .split(',')
    .map(Number) as [number, number, number, number]
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } as DOMRect
}

/** Every character 10 px wide, from its element's left edge. */
function layOut(): void {
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const boxes = Array.from(this.getClientRects())
    const left = Math.min(...boxes.map((box) => box.left))
    const top = Math.min(...boxes.map((box) => box.top))
    const right = Math.max(...boxes.map((box) => box.right))
    const bottom = Math.max(...boxes.map((box) => box.bottom))
    return new DOMRect(left, top, right - left, bottom - top)
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rectOf(this)
  })
  Range.prototype.getClientRects = function (this: Range) {
    const box = rectOf(this.startContainer.parentElement)
    const left = box.left + this.startOffset * 10
    const rect = { ...box, x: left, left, width: 10, right: left + 10 }
    return [rect] as unknown as DOMRectList
  }
}

const face: FaceSource = { url: '/fonts/Test.ttf', bold: false, italic: false }
const loaded: LoadedFace = { bytes: new Uint8Array(), has: () => true, baseline: 0.8 }
const text = 'color: rgb(0, 0, 0); font-size: 10px; overflow-x: visible; overflow-y: visible'

describe('Export PDF page DOM', () => {
  it('reads only the words visible on the page and hides only those', async () => {
    layOut()
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span id="shown" data-rect="10,10,110,12" style="${text}">Shown words</span>` +
      `<span id="edge" data-rect="180,80,40,12" style="${text}">Edge</span>` +
      `<span id="below" data-rect="10,150,100,12" style="${text}">Below page</span>` +
      `<div data-rect="0,40,50,20" style="${text}; overflow-x: hidden; overflow-y: hidden">` +
      `<span id="clipped" data-rect="10,70,120,12" style="${text}">Clipped text</span></div>` +
      `</div>`
    const page = document.getElementById('page')!
    const nodes = new Map(
      ['shown', 'edge', 'below', 'clipped'].map((id) => [
        id,
        document.getElementById(id)!.firstChild!,
      ]),
    )
    const words = await readWords(
      page,
      () => [face],
      async () => loaded,
    )
    // a word cut by the page edge still shows, so it is still text
    expect(words.map((word) => word.text)).toEqual(['Shown', ' ', 'words', 'Edge'])
    const holder = (id: string) => nodes.get(id)!.parentElement!.id
    // read text is hidden from the picture, text that never shows is left alone
    expect(holder('shown')).toBe('')
    expect(holder('edge')).toBe('')
    expect(holder('below')).toBe('below')
    expect(holder('clipped')).toBe('clipped')
  })

  it('a line whose box only grazes the page window is not read', async () => {
    // the next page's first line starts a fraction of a pixel inside the clip: its
    // glyphs do not show, but read as text it was found twice by search
    layOut()
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span data-rect="10,10,40,12" style="${text}">Shown</span>` +
      `<span data-rect="10,99.4,40,12" style="${text}">Grazing</span></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => word.text)).toEqual(['Shown'])
  })

  it('a line whose middle lies past the page window is not read, one whose middle is inside is', async () => {
    // pagination corpus 09 (SimSun, 1.15 lines): the fortieth line's box reaches 1.6 px
    // into a 39-line page; its glyphs do not show there, yet pdftotext found it twice
    layOut()
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span data-rect="10,60,40,23" style="${text}">Last</span>` +
      `<span data-rect="10,98.4,40,23" style="${text}">Next</span>` +
      `<div data-rect="0,0,200,50" style="${text}; overflow-x: hidden; overflow-y: hidden">` +
      `<span data-rect="100,35,40,23" style="${text}">Cut</span>` +
      `<span data-rect="150,40,40,23" style="${text}">Hidden</span></div></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    // "Cut" shows 15 of its 23 px in the clip, "Hidden" 10
    expect(words.map((word) => word.text)).toEqual(['Last', 'Cut'])
  })

  it('a word an overflow clip cuts keeps only the characters inside the clip', async () => {
    // a TOC leader (flex cell, overflow hidden) runs far past its cell: drawn whole,
    // its text overlapped the page number and copy/search split the line
    layOut()
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<div data-rect="0,0,50,20" style="${text}; overflow-x: hidden; overflow-y: hidden">` +
      `<span data-rect="0,0,300,12" style="${text}">..............................</span></div>` +
      `</div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => word.text)).toEqual(['.....'])
    expect(words[0]!.x + words[0]!.width).toBeLessThanOrEqual(50)
  })

  it('an absolutely positioned box escapes the clips below its containing block', async () => {
    // a page-anchored box in a preview column window: the window clips its
    // flow, but the box's containing block is the sheet above the window
    layOut()
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}; position: relative">` +
      `<div data-rect="0,0,200,40" style="${text}; overflow-x: hidden; overflow-y: hidden">` +
      `<div style="${text}"><span id="escaped" data-rect="10,80,70,12" style="${text}; position: absolute">Escaped</span></div>` +
      `</div>` +
      `<div data-rect="0,0,200,40" style="${text}; overflow-x: hidden; overflow-y: hidden; position: relative">` +
      `<span id="held" data-rect="10,60,40,12" style="${text}; position: absolute">Held</span>` +
      `</div>` +
      `</div>`
    const page = document.getElementById('page')!
    const words = await readWords(
      page,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => word.text)).toEqual(['Escaped'])
    expect(words[0].clip).toBeNull()
  })

  it('text inside MathML is neither read nor wrapped, so the equation keeps its layout', async () => {
    // a span inside <mi> or <mo> makes MathML lay the token out again: radicals and
    // fraction bars move away from their content in the picture
    layOut()
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span id="before" data-rect="10,10,60,12" style="${text}">Power</span>` +
      `<math data-rect="80,10,60,24" style="${text}"><msqrt data-rect="80,10,60,24" style="${text}">` +
      `<mi id="a" data-rect="90,10,10,12" style="${text}">a</mi>` +
      `<mo id="plus" data-rect="100,10,10,12" style="${text}">+</mo>` +
      `<mfrac data-rect="110,10,20,24" style="${text}">` +
      `<mn id="one" data-rect="110,10,10,12" style="${text}">1</mn>` +
      `<mn data-rect="110,22,10,12" style="${text}">2</mn></mfrac>` +
      `</msqrt></math></div>`
    const page = document.getElementById('page')!
    const tokens = ['a', 'plus', 'one'].map((id) => document.getElementById(id)!)
    const words = await readWords(
      page,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => word.text)).toEqual(['Power'])
    for (const token of tokens) {
      expect(token.childNodes).toHaveLength(1)
      expect(token.firstChild!.nodeType).toBe(Node.TEXT_NODE)
    }
  })

  it('measured spaces remain in PDF text without moving adjacent words', async () => {
    layOut()
    const value = 'draws this line'
    const width = (char: string) => (char === ' ' ? 0.2 : 10)
    Range.prototype.getClientRects = function (this: Range) {
      const left = [...value.slice(0, this.startOffset)].reduce((x, char) => x + width(char), 0)
      return [new DOMRect(left, 0, width(value[this.startOffset]!), 12)] as unknown as DOMRectList
    }
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span data-rect="0,0,131,12" style="${text}">${value}</span></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => word.text).join('')).toBe(value)
    expect(words.filter((word) => word.text.trim()).map((word) => word.text)).toEqual([
      'draws',
      'this',
      'line',
    ])
    const positions = words.filter((word) => word.text.trim()).map((word) => word.x)
    for (const [index, expected] of [0, 50.2, 90.4].entries())
      expect(positions[index]).toBeCloseTo(expected, 6)
  })

  it('a word the browser wraps in the middle is read as two pieces', async () => {
    layOut()
    // a 50 px line: "abcdefgh" breaks after "abcde" (overflow-wrap: anywhere, a long URL)
    Range.prototype.getClientRects = function (this: Range) {
      const i = this.startOffset
      const left = (i % 5) * 10
      const top = Math.floor(i / 5) * 12
      const rect = { x: left, y: top, left, top, width: 10, height: 12 }
      return [{ ...rect, right: left + 10, bottom: top + 12 }] as unknown as DOMRectList
    }
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span data-rect="0,0,50,24" style="${text}">abcdefgh</span></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => [word.text, word.x, word.top])).toEqual([
      ['abcde', 0, 0],
      ['fgh', 0, 12],
    ])
    expect(words.every((word) => word.face === face)).toBe(true)
  })

  it('a distributed line is read one character at a time', async () => {
    // w:jc="distribute" spreads the letters (text-justify: inter-character): drawn as
    // whole words, each word's glyphs were stretched to its spread width
    layOut()
    Range.prototype.getClientRects = function (this: Range) {
      const left = this.startOffset * 20
      const rect = { x: left, y: 0, left, top: 0, width: 10, height: 12 }
      return [{ ...rect, right: left + 10, bottom: 12 }] as unknown as DOMRectList
    }
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<p data-rect="0,0,200,12" style="${text}; text-align: justify; text-justify: inter-character">` +
      `ab cd</p></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => [word.text, word.x, word.width])).toEqual([
      ['a', 0, 10],
      ['b', 20, 10],
      [' ', 40, 10],
      ['c', 60, 10],
      ['d', 80, 10],
    ])
    // each letter keeps its natural width; the spacing stays beside it
    expect(words.every((word) => word.spread)).toBe(true)
  })

  it('the gap text-autospace adds after a character is not part of its word', async () => {
    // Chromium adds 1/8 em (here 1.25 px) to the advance of the character before an
    // ideograph-digit boundary; read whole, each word was stretched by its gap
    layOut()
    const boxes: Record<string, [number, number]> = {
      a: [0, 11.25],
      b: [11.25, 11.25],
      c: [22.5, 10],
    }
    Range.prototype.getClientRects = function (this: Range) {
      const [left, width] = boxes[(this.startContainer.parentElement as HTMLElement).id]!
      const rect = { x: left, y: 0, left, top: 0, width, height: 12 }
      return [{ ...rect, right: left + width, bottom: 12 }] as unknown as DOMRectList
    }
    const spaced = `${text}; text-autospace: normal`
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${spaced}">` +
      `<p data-rect="0,0,200,12" style="${spaced}">` +
      `<span id="a" style="${spaced}">第</span><span id="b" style="${spaced}">2</span>` +
      `<span id="c" style="${spaced}">行</span></p></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => [word.text, word.x, word.width])).toEqual([
      ['第', 0, 10],
      ['2', 11.25, 10],
      ['行', 22.5, 10],
    ])
  })

  it('a combining mark with no advance of its own stays in its word', async () => {
    layOut()
    // decomposed "été rose\u0301": each accent draws over the letter before it, 0 px wide
    const value = 'e\u0301te\u0301 rose\u0301'
    const marks = new Set([1, 4, 10])
    Range.prototype.getClientRects = function (this: Range) {
      const i = this.startOffset
      const advance = [...value.slice(0, i)].filter((_, at) => !marks.has(at)).length * 10
      const width = marks.has(i) ? 0 : 10
      const rect = { x: advance, y: 0, left: advance, top: 0, width, height: 12 }
      return [{ ...rect, right: advance + width, bottom: 12 }] as unknown as DOMRectList
    }
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span data-rect="0,0,90,12" style="${text}">${value}</span></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => word.text)).toEqual(['e\u0301te\u0301', ' ', 'rose\u0301'])
  })

  it('grapheme bounds preserve base letters and joining controls in PDF words', async () => {
    layOut()
    const value = 'بِسْمِ می\u200cرود'
    const clusters = [...new Intl.Segmenter('ar', { granularity: 'grapheme' }).segment(value)]
    Range.prototype.getClientRects = function (this: Range) {
      const cluster = clusters.filter((part) => part.index <= this.startOffset).at(-1)!
      const left = 150 - clusters.indexOf(cluster) * 10
      // Firefox assigns the cluster's advance to its last code point.
      const width = this.endOffset >= cluster.index + cluster.segment.length ? 10 : 0
      const rect = {
        x: left,
        y: 0,
        left,
        top: 0,
        width,
        height: 12,
        right: left + width,
        bottom: 12,
      }
      // Chromium reports the joining control's empty box before its base letter.
      return (cluster.segment.includes('\u200c')
        ? [{ ...rect, width: 0, right: left }, rect]
        : [rect]) as unknown as DOMRectList
    }
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span dir="rtl" data-rect="0,0,160,12" style="${text}">${value}</span></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => word.text).join('')).toBe(value)
    expect(words.map((word) => [word.x, word.width])).toEqual([[70, 90]])
  })

  it('RTL words stay together with their browser bounds', async () => {
    layOut()
    // each later letter sits left of the one before
    Range.prototype.getClientRects = function (this: Range) {
      const left = 150 - this.startOffset * 10
      const rect = { x: left, y: 0, left, top: 0, width: 10, height: 12 }
      return [{ ...rect, right: left + 10, bottom: 12 }] as unknown as DOMRectList
    }
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span dir="rtl" data-rect="110,0,50,12" style="${text}">שלום</span></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [face],
      async () => loaded,
    )
    expect(words.map((word) => [word.text, word.direction, word.x, word.width])).toEqual([
      ['שלום', 'rtl', 120, 40],
    ])
    expect(words.every((word) => word.face === face)).toBe(true)
  })

  it('a word no single face draws is split where its face changes', async () => {
    layOut()
    // a font cut into unicode-range files: the first file has the Latin letters and one
    // ideograph, the second the other ideograph
    const first: FaceSource = { url: 'first', bold: false, italic: false }
    const second: FaceSource = { url: 'second', bold: false, italic: false }
    const faces = new Map<string, LoadedFace>([
      ['first', { ...loaded, has: (cp) => 'ab中 '.includes(String.fromCodePoint(cp)) }],
      ['second', { ...loaded, has: (cp) => cp === '文'.codePointAt(0) }],
    ])
    document.body.innerHTML =
      `<div id="page" data-rect="0,0,200,100" style="${text}">` +
      `<span data-rect="10,0,100,12" style="${text}">ab中文 ab</span></div>`
    const words = await readWords(
      document.getElementById('page')!,
      () => [first, second],
      async (source) => faces.get(source.url) ?? null,
    )
    expect(words.map((word) => [word.text, word.face.url, word.x, word.width])).toEqual([
      ['ab中', 'first', 10, 30],
      ['文', 'second', 40, 10],
      [' ', 'first', 50, 10],
      ['ab', 'first', 60, 20],
    ])
  })

  it('a page picture waits for two small drawings to match, then draws the page once', async () => {
    layOut()
    // the page lives in another document, like Sheets' script-less print frame
    const frameDocument = document.implementation.createHTMLDocument('print')
    const page = frameDocument.createElement('div')
    page.setAttribute('data-rect', '0,0,100,50')
    frameDocument.body.append(page)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.append(document.createTextNode('page\u0001'))

    const decoded: HTMLImageElement[] = []
    HTMLImageElement.prototype.decode = async function (this: HTMLImageElement) {
      decoded.push(this)
    }
    const canvases: HTMLCanvasElement[] = []
    const calls: string[] = []
    let draws = 0
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      canvases.push(this)
      const { width } = this
      const context = {
        fillStyle: '',
        fillRect: () => calls.push(`fill ${context.fillStyle} ${width}`),
        drawImage: () => {
          draws += 1
          calls.push(`draw ${width}`)
        },
        // the first drawing still uses a fallback face; later ones agree
        getImageData: () => ({ data: new Uint8ClampedArray(8).fill(Math.min(draws, 2)) }),
      }
      return context as unknown as CanvasRenderingContext2D
    } as unknown as typeof HTMLCanvasElement.prototype.getContext)
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      calls.push(`blob ${this.width} ${type} ${quality}`)
      callback(new Blob([jpeg]))
    }

    const bytes = await pagePicture(page, svg)
    expect([...bytes]).toEqual([...jpeg])
    // decoded by this document's image, never by the frame's
    expect(decoded).toHaveLength(1)
    expect(decoded[0]!.ownerDocument).toBe(document)
    expect(decodeURIComponent(decoded[0]!.src)).toMatch(/^data:image\/svg\+xml;charset=utf-8,<svg/)
    expect(decodeURIComponent(decoded[0]!.src)).not.toContain('\u0001')
    // the web fonts load once the picture is first drawn: small drawings until two
    // agree (a full-size one cost a raster and a 14 MB pixel read each), then the page
    // once at twice the CSS size, on white paper
    expect(canvases.map((canvas) => [canvas.width, canvas.height])).toEqual([
      [50, 25],
      [200, 100],
    ])
    expect(calls).toEqual([
      'fill #ffffff 50',
      'draw 50',
      'fill #ffffff 50',
      'draw 50',
      'fill #ffffff 50',
      'draw 50',
      'fill #ffffff 200',
      'draw 200',
      'blob 200 image/jpeg 0.92',
    ])
  })
})
