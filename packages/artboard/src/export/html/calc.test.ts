// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Interactive slides in the exports (docs/spec/editors/presentation.md, Interactive slides,
// Exports): still pictures draw the defaults; the HTML export keeps the results live with
// one constant inline script that walks each result's formula tree.
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import type { ArtboardDocument, FormControlElement, TextCalc, TextElement } from '../../types'
import { createDocument, createFormControl, createPage, createText } from '../../utils/factory'
import { calcPayload, calcText, syncResults } from '../../calc/evaluate'
import { inputValues } from '../../calc/model'
import { loadCalc } from '../../calc/load'
import { CALC_SOURCE } from '../../calc/walker'
import { buildHtmlFiles, exportHtml } from './bundle'
import { pageToSvg } from '../svg'
import { withRenderedPage } from '../rasterize'

type PageWindow = Window &
  typeof globalThis & { KeyboardEvent: typeof KeyboardEvent; InputEvent: typeof InputEvent }
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (
    html: string,
    options: {
      url?: string
      runScripts?: string
      pretendToBeVisual?: boolean
      beforeParse?: (window: PageWindow) => void
    },
  ) => { window: PageWindow }
}

/** an exported page running its scripts in jsdom */
function run(html: string): PageWindow {
  return new JSDOM(html, {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.Element.prototype.animate = function () {
        return {
          cancel() {},
          pause() {},
          play() {},
          finish() {},
          effect: { getTiming: () => ({}) },
        } as unknown as Animation
      }
      window.document.getAnimations = () => []
      window.matchMedia = (() => ({
        matches: false,
        addEventListener() {},
        addListener() {},
      })) as never
    },
  }).window
}

const input = (name: string, value: string, over: Partial<FormControlElement> = {}) =>
  createFormControl('number', {
    id: `in-${name}`,
    fieldName: name,
    label: `Label ${name}`,
    value,
    x: 40,
    y: 40,
    ...over,
  })
const result = (id: string, calc: Partial<TextCalc>, over: Partial<TextElement> = {}) =>
  createText({
    id,
    x: 40,
    y: 200,
    width: 400,
    height: 60,
    text: '',
    calc: { formula: '', decimals: 2, prefix: '', suffix: '', ...calc },
    ...over,
  })

/** a deck: price and qty on slide 1, the total on slide 2 */
function deck(): ArtboardDocument {
  const doc = createDocument({ width: 960, height: 540 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [
    input('price', '12.5', { min: 0, max: 100, step: 0.5 }),
    input('qty', '3', { y: 120 }),
  ]
  const second = createPage()
  second.elements = [result('total', { formula: 'price * qty', prefix: '$' })]
  doc.pages.push(second)
  return syncResults(doc)
}

/** a website: the input on the home page, the result on the second page with an input of its own */
function site(): ArtboardDocument {
  const doc = createDocument({ width: 1280, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.name = 'Home'
  doc.pages[0]!.elements = [input('rate', '0.2')]
  const second = createPage()
  second.name = 'Quote'
  second.elements = [
    input('amount', '100', { y: 40 }),
    result('quote', { formula: 'amount * (1 + rate)', decimals: 1, suffix: ' kg' }),
  ]
  doc.pages.push(second)
  return syncResults(doc)
}

const resultText = (root: ParentNode, id: string) =>
  root.querySelector(`[data-el-id="${id}"]`)!.textContent!.trim()

/** types into a number input as a visitor does */
function type(window: PageWindow, field: HTMLInputElement, value: string) {
  field.value = value
  field.dispatchEvent(new window.Event('input', { bubbles: true }))
}

beforeAll(async () => {
  await loadCalc()
  if (!document.fonts)
    Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
})

describe('interactive slides in the exports', () => {
  it('PNG, PDF and SVG draw the defaults', async () => {
    const doc = deck()
    // SVG: the inputs with their default values, the result's stored text
    const one = pageToSvg(doc, 0)
    expect(one).toContain('12.5')
    expect(one).toContain('Label price')
    expect(pageToSvg(doc, 1)).toContain('$37.50')
    // PNG and PDF draw the page the canvas renderer mounts (rasterize.ts)
    const drawn = await withRenderedPage(doc.pages[0]!, doc.width, doc.height, async (node) =>
      [...node.querySelectorAll('input')].map((i) => i.value),
    )
    expect(drawn).toEqual(['12.5', '3'])
    const text = await withRenderedPage(doc.pages[1]!, doc.width, doc.height, async (node) =>
      resultText(node, 'total'),
    )
    expect(text).toBe('$37.50')
  })

  it('the HTML export keeps results live with one constant inline script', async () => {
    const doc = deck()
    const files = buildHtmlFiles(doc, 'deck')
    const html = files.get('index.html') as string
    const page = new DOMParser().parseFromString(html, 'text/html')
    // native inputs with their name, value, step, min and max
    const price = page.querySelector<HTMLInputElement>('input[name="price"]')!
    expect(price.type).toBe('number')
    expect(price.getAttribute('value')).toBe('12.5')
    expect(price.getAttribute('step')).toBe('0.5')
    expect(price.getAttribute('min')).toBe('0')
    expect(price.getAttribute('max')).toBe('100')
    expect(page.querySelector('input[name="qty"]')!.hasAttribute('min')).toBe(false)
    // the result shows its default (JavaScript off) and carries its formula
    const box = page.querySelector('[data-el-id="total"] [data-calc]')!
    expect(box.textContent).toBe('$37.50')
    expect(JSON.parse(box.getAttribute('data-calc')!)).toEqual(
      calcPayload(doc, (doc.pages[1]!.elements[0] as TextElement).calc!),
    )
    // exactly one copy of the constant script, as its own element
    const scripts = [...page.querySelectorAll('script')].map((s) => s.textContent)
    expect(scripts.filter((s) => s === CALC_SOURCE)).toHaveLength(1)
    expect(scripts.filter((s) => s?.includes('data-calc'))).toHaveLength(1)
    // another document carries the very same text
    const other = buildHtmlFiles(site(), 'site').get('quote.html') as string
    expect(other).toContain(`<script>${CALC_SOURCE}</script>`)

    // it runs: typing updates the result, clamped to min and max, empty counts as 0
    const window = run(html)
    const field = window.document.querySelector<HTMLInputElement>('input[name="price"]')!
    type(window, field, '20')
    expect(resultText(window.document, 'total')).toBe('$60.00')
    type(window, field, '1000')
    expect(resultText(window.document, 'total')).toBe('$300.00')
    type(window, field, '')
    expect(resultText(window.document, 'total')).toBe('$0.00')
    // the styled element keeps its style: only its text changes
    expect(window.document.querySelector('[data-calc]')!.getAttribute('style')).toBe(
      box.getAttribute('style'),
    )
    window.close()

    // the folder moves it to js/site.js; the single file keeps it inline
    const zip = unzipSync(
      new Uint8Array(await (await exportHtml(doc, 'deck', { format: 'folder' })).arrayBuffer()),
    )
    expect(strFromU8(zip['js/site.js']!)).toContain(CALC_SOURCE)
    expect(strFromU8(zip['index.html']!)).not.toContain(CALC_SOURCE)
    const single = await (await exportHtml(doc, 'deck', { format: 'single' })).text()
    expect(single).toContain(CALC_SOURCE)
  })

  it('the live script uses no eval, Function or HTML sink and loads nothing', () => {
    // read as text: no code from strings, no HTML or script sinks, no requests, no timers
    const forbidden =
      /\beval\b|\bFunction\b|innerHTML|outerHTML|insertAdjacentHTML|document\.write|createElement|setAttribute|\.src\b|href|srcdoc|fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|import\s*\(|importScripts|setTimeout|setInterval|location|postMessage|localStorage/
    expect(CALC_SOURCE).not.toMatch(forbidden)
    // the only write is a text
    expect(CALC_SOURCE.match(/\.\w+\s*=[^=]/g)).toEqual(['.textContent = '])
    // and it behaves exactly as the evaluator for many formulas
    const names = { a: '1234.5', b: '-3', c: '0', d: '7', e: '0.125' }
    const cases: [string, number, string?, string?][] = [
      ['a + b * d', 2],
      ['(a + b) * d', 0, '¥'],
      ['a / c', 2],
      ['a / 0.001', 4, '', ' kg'],
      ['a % d', 3],
      ['-a', 2],
      ['--b', 0],
      ['b * 0.0001', 2],
      ['a < b', 0],
      ['a <= a', 0],
      ['a > b', 0],
      ['b >= d', 0],
      ['a == 1234.5', 0],
      ['a != a', 0],
      ['round(a)', 0],
      ['round(a, 1)', 1],
      ['round(a / 3, 2)', 4],
      ['round(e, 2)', 3],
      ['round(-2.5)', 0],
      ['round(a, -2)', 0],
      ['min(a, b, d)', 2],
      ['max(a, b, d)', 2],
      ['sum(a, b, d, e)', 3],
      ['abs(b)', 1],
      ['if(c, a / c, -1)', 2],
      ['if(a > d, a, d)', 2],
      ['if(b, 1, 2) + if(c, 3, 4)', 0],
      ['a * a * a * a', 10],
      ['pi * d * d', 5],
      ['1e21 * a', 0],
      ['0 / 0', 2],
      ['e * 1000000', 2, '-', '%'],
    ]
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements = Object.entries(names).map(([n, v], i) =>
      input(n, v, { y: i * 80, ...(n === 'd' ? { min: 0, max: 5 } : {}) }),
    )
    const typed = { a: '99.95', b: '', c: '2', d: '9', e: 'junk' }
    const markup = (payloads: (object | null)[]) =>
      Object.entries(typed)
        .map(
          ([n, v]) =>
            `<input type="number" name="${n}" value="${v}"${n === 'd' ? ' min="0" max="5"' : ''}>`,
        )
        .join('') +
      payloads
        .map((p, i) => `<div id="r${i}" data-calc='${JSON.stringify(p).replace(/'/g, '&#39;')}'></div>`)
        .join('')
    const calcs = cases.map(
      ([formula, decimals, prefix = '', suffix = '']): TextCalc => ({
        formula,
        decimals,
        prefix,
        suffix,
      }),
    )
    const payloads = calcs.map((c) => calcPayload(doc, c))
    expect(payloads.every(Boolean)).toBe(true)
    const window = run(`<!doctype html><body>${markup(payloads)}<script>${CALC_SOURCE}</script>`)
    // over the defaults written into the inputs' values first
    for (const field of window.document.querySelectorAll('input'))
      type(window, field, names[field.name as keyof typeof names])
    const defaults = inputValues(doc)
    calcs.forEach((c, i) =>
      expect(window.document.getElementById(`r${i}`)!.textContent, c.formula).toBe(
        calcText(c, defaults),
      ),
    )
    // then over what a visitor typed (clamped, empty and unreadable as 0)
    for (const field of window.document.querySelectorAll('input'))
      type(window, field, typed[field.name as keyof typeof typed])
    const values = inputValues(doc, { ...typed, e: '' })
    calcs.forEach((c, i) =>
      expect(window.document.getElementById(`r${i}`)!.textContent, c.formula).toBe(
        calcText(c, values),
      ),
    )
    window.close()
  })

  it('a website page computes with the defaults of inputs on other pages', () => {
    const doc = structuredClone(site())
    for (const exact of [true, false]) {
      if (!exact)
        doc.pages[1]!.autoLayout = {
          direction: 'column',
          gap: 12,
          padding: { t: 20, r: 20, b: 20, l: 20 },
          align: 'stretch',
          justify: 'start',
        }
      const files = buildHtmlFiles(doc, 'site', undefined, 'en', 'Pause', undefined, exact)
      const html = files.get('quote.html') as string
      const payload = JSON.parse(
        new DOMParser()
          .parseFromString(html, 'text/html')
          .querySelector('[data-calc]')!
          .getAttribute('data-calc')!,
      )
      expect(payload.v).toEqual({ amount: 100, rate: 0.2 })
      const window = run(html)
      expect(resultText(window.document, 'quote')).toBe('120.0 kg')
      type(window, window.document.querySelector<HTMLInputElement>('input[name="amount"]')!, '250')
      expect(resultText(window.document, 'quote')).toBe('300.0 kg')
      window.close()
    }
  })

  it('a page without a result has no calc script', () => {
    const files = buildHtmlFiles(site(), 'site', undefined, 'en', 'Pause', undefined, true)
    expect(files.get('index.html')).not.toContain('data-calc')
    expect(files.get('index.html')).not.toContain(CALC_SOURCE)
    expect(files.get('quote.html')).toContain(CALC_SOURCE)
    // a deck without a result has none either, its inputs exported all the same
    const plain = structuredClone(deck())
    plain.pages.pop()
    const html = buildHtmlFiles(plain, 'deck').get('index.html') as string
    expect(html).toContain('name="price"')
    expect(html).not.toContain(CALC_SOURCE)
  })

  it("the exported deck's keys do not fire while an input has the focus", () => {
    const window = run(buildHtmlFiles(deck(), 'deck').get('index.html') as string)
    const current = () =>
      window.document.querySelector('.artboard-slide.is-current')!.getAttribute('data-index')
    const field = window.document.querySelector<HTMLInputElement>('input[name="price"]')!
    field.focus()
    for (const key of ['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter', 'End'])
      field.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
    expect(current()).toBe('0')
    // a click on the input or its label does not advance
    field.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 900 }))
    field.labels![0]!.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 900 }))
    expect(current()).toBe('0')
    // Escape leaves the input; then the keys turn the slides again
    field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(window.document.activeElement).not.toBe(field)
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(current()).toBe('1')
    window.close()
  })
})
