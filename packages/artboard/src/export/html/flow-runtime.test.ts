// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Layout is CSS only (docs/spec/auto-layout.md, Pure CSS layout): the exported page's script
// may animate transforms and opacity, never sizes or positions.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import { buildHtmlFiles } from './bundle'

const LAYOUT =
  /^(width|height|left|top|right|bottom|inset|margin|padding|min-|max-|flex|grid|order|display|position)/

function site(kind: 'site' | 'app'): ArtboardDocument {
  const doc = createDocument({ name: 'Flow', width: kind === 'app' ? 390 : 1440, height: 900 })
  doc.kind = kind
  const text = {
    ...createText({ id: 't', text: 'Hello there, this is a page' }),
    animation: { effect: 'fade', trigger: 'auto', duration: 400, delay: 0 },
  } as CanvasElement
  const row = {
    id: 'row',
    type: 'group',
    x: 0,
    y: 0,
    width: doc.width,
    height: 300,
    rotation: 0,
    opacity: 1,
    autoLayout: {
      direction: 'row',
      gap: 24,
      padding: { t: 40, r: 40, b: 40, l: 40 },
      align: 'start',
      justify: 'start',
    },
    children: [text, { ...createShape({ id: 's' }), layout: { width: 'fill' } }],
  } as CanvasElement
  doc.pages[0]!.elements = [row]
  doc.pages[0]!.autoLayout = {
    direction: 'column',
    gap: 0,
    padding: { t: 0, r: 0, b: 0, l: 0 },
    align: 'start',
    justify: 'start',
  }
  return doc
}

/** every element's layout declarations in its style attribute */
const snapshot = (d: Document) =>
  Array.from(d.querySelectorAll<HTMLElement>('[style]')).map((n) =>
    Array.from(n.style)
      .filter((p) => LAYOUT.test(p))
      .map((p) => `${p}:${n.style.getPropertyValue(p)}`)
      .join(';'),
  )

/** jsdom with scripts on (no types are installed for it) */
type Dom = { window: Window & typeof globalThis }
const jsdom = async () =>
  ((await import('jsdom' as string)) as { JSDOM: new (html: string, o: object) => Dom }).JSDOM

describe('flow export runtime (docs/spec/auto-layout.md, Pure CSS layout)', () => {
  for (const kind of ['site', 'app'] as const)
    it(`the ${kind} runtime never writes sizes or positions`, { timeout: 30_000 }, async () => {
      const files = buildHtmlFiles(site(kind), kind)
      const html =
        files.get(kind === 'app' ? 'screen-1-page-1.html' : 'index.html') ??
        [...files.values()].find((v) => typeof v === 'string' && v.includes('al-page'))
      expect(typeof html).toBe('string')
      const errors: string[] = []
      const JSDOM = await jsdom()
      const dom = new JSDOM(html as string, { runScripts: 'dangerously', pretendToBeVisual: true })
      dom.window.addEventListener('error', (e: ErrorEvent) => errors.push(String(e.message)))
      const before = snapshot(dom.window.document)
      await new Promise((r) => setTimeout(r, 50))
      dom.window.dispatchEvent(new dom.window.Event('resize'))
      dom.window.dispatchEvent(new dom.window.Event('scroll'))
      dom.window.dispatchEvent(new dom.window.Event('load'))
      await new Promise((r) => setTimeout(r, 100))
      expect(snapshot(dom.window.document)).toEqual(before)
      // the script ran (the reveal measured the page) without failing
      expect(errors).toEqual([])
      dom.window.close()
    })
})
