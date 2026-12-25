// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Characters no face draws stay in the page picture on their own (src/words.ts,
// `keepUndrawnInPicture`), so the rest of their text node is still real text.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import { keepUndrawnInPicture, notInTextLayer, pictureTexts, readWords } from '../src'
import { layOut, localLoader } from './helpers'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** draws Latin, CJK and the punctuation around them; no emoji */
const drawable = (codePoint: number) =>
  codePoint < 0x2000 || (codePoint >= 0x3000 && codePoint < 0xa000)

describe('pictureTexts', () => {
  it('lists the words that show and are in the page picture only', async () => {
    layOut()
    const at = (y: number, style = '') =>
      `data-rect="0,${y},300,12" style="color: rgb(0, 0, 0); font-size: 10px; ${style}"`
    document.body.innerHTML =
      `<div data-rect="0,0,400,100" style="overflow-x: visible; overflow-y: visible">` +
      `<p ${at(0)}>Read</p><svg data-rect="0,20,300,12"><text ${at(20)}>North 12</text></svg>` +
      `<p ${at(40)}>สวัสดี and Latin</p><p ${at(60, 'opacity: 0')}>Unseen</p>` +
      `<p ${at(60, 'visibility: hidden')}>Hidden</p><p ${at(60)}>•</p><p ${at(200)}>Off</p></div>`
    const page = document.body.firstElementChild as HTMLElement
    const face = { url: '/LiberationSans-Regular.ttf', bold: false, italic: false }
    let left: string[] = []
    const words = await readWords(
      page,
      () => [face],
      localLoader,
      (nodes) => (left = pictureTexts(page, new Set(nodes))),
    )
    expect(words.map((word) => word.text)).toEqual(['Read', '•'])
    expect(left).toEqual(['North 12', 'สวัสดี and Latin'])
  })

  it('leaves out what the text of any page has too', async () => {
    layOut()
    const at = (x: number, y: number) =>
      `data-rect="${x},${y},300,12" style="color: rgb(0, 0, 0); font-size: 10px"`
    document.body.innerHTML =
      `<div data-rect="0,0,400,100" style="overflow-x: visible; overflow-y: visible">` +
      `<p ${at(0, 0)}>New York</p><p ${at(200, 0)}>City</p><p ${at(0, 20)}>12</p></div>`
    const face = { url: '/LiberationSans-Regular.ttf', bold: false, italic: false }
    const page = document.body.firstElementChild as HTMLElement
    const words = await readWords(
      page,
      () => [face],
      localLoader,
      () => {},
    )
    const chart = ['New York', 'York City', 'NewYork', '12', '120', 'South']
    expect(notInTextLayer(chart, words)).toEqual(['NewYork', '120', 'South'])
    // the letters of a word drawn in two faces are one word
    const [first] = words
    const halves = [
      { ...first!, text: 'So', x: 0, width: 20 },
      { ...first!, text: 'uth', x: 20, width: 30 },
    ]
    expect(notInTextLayer(['South'], halves)).toEqual([])
  })

  it('lists the words of an SVG picture that shows', () => {
    layOut()
    // where Trusted Types are enforced, the parser refuses a plain string
    vi.stubGlobal('trustedTypes', {
      createPolicy: () => ({ createHTML: (html: string) => ({ toString: () => html }) }),
    })
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const svg = (text: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg"><text>${text}</text><text>•</text></svg>`
    const url = (text: string) => `data:image/svg+xml,${encodeURIComponent(svg(text))}`
    const box = (y: number) => `data-rect="0,${y},300,40"`
    document.body.innerHTML =
      `<div data-rect="0,0,400,100" style="overflow-x: visible; overflow-y: visible">` +
      `<img ${box(0)} src="data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(svg('Q1 <tspan>Größe</tspan>')))}">` +
      `<svg ${box(20)}><image ${box(20)} href="${url('Filled')}"/></svg>` +
      `<img ${box(20)} src="data:image/png;base64,AAAA"><img ${box(20)} src="data:image/svg+xml,width=100%">` +
      `<img ${box(20)} style="opacity: 0" src="${url('Unseen')}"><img ${box(200)} src="${url('Off')}"></div>`
    const page = document.body.firstElementChild as HTMLElement
    expect(pictureTexts(page, new Set())).toEqual(['Q1 Größe', 'Filled'])
    expect(parse.mock.calls.filter(([file]) => typeof file === 'string')).toEqual([])
  })
})

describe('keepUndrawnInPicture', () => {
  it('wraps only the characters no face draws, a whole emoji at a time', () => {
    document.body.innerHTML = '<p>Read 📚 and 👍🏽 here, 日本語 <b>bold ❤️</b></p>'
    keepUndrawnInPicture(document.body, drawable)
    const marked = [...document.querySelectorAll('[data-pdf-picture-text]')].map(
      (span) => span.textContent,
    )
    expect(marked).toEqual(['📚', '👍🏽', '❤️'])
    // the text reads the same and nothing else moved
    expect(document.body.textContent).toBe('Read 📚 and 👍🏽 here, 日本語 bold ❤️')
    expect(document.querySelector('p')!.firstChild!.textContent).toBe('Read ')
  })

  it('leaves text every character of which is drawn untouched', () => {
    document.body.innerHTML = '<p>Plain text, 中文</p>'
    const before = document.body.innerHTML
    keepUndrawnInPicture(document.body, drawable)
    expect(document.body.innerHTML).toBe(before)
  })

  it('joins neighbouring undrawn characters into one span', () => {
    document.body.innerHTML = '<p>a📚📖b</p>'
    keepUndrawnInPicture(document.body, drawable)
    expect(
      [...document.querySelectorAll('[data-pdf-picture-text]')].map((s) => s.textContent),
    ).toEqual(['📚📖'])
  })
})
