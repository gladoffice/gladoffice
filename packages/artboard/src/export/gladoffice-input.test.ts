// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { domToForeignObjectSvg } from 'modern-screenshot'
import { insertElements } from '../components/actions'
import { editor } from '../store/editorStore.svelte'
import { createDocument, createShape } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { withRenderedPage } from './rasterize'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

it('opening default shapes cannot inject resource URLs into inserted shapes or exports', async () => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { ready: Promise.resolve(), check: () => true },
  })
  // jsdom lacks the browser APIs the real screenshot serializer uses.
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,')
  Object.defineProperty(SVGElement.prototype, 'href', {
    configurable: true,
    get() {
      const element = this as SVGElement
      return {
        get baseVal() {
          return element.getAttribute('href') ?? ''
        },
        set baseVal(value: string) {
          element.setAttribute('href', value)
        },
      }
    },
  })
  const fetch = vi.fn(
    async () =>
      new Response(
        new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' }),
      ),
  )
  vi.stubGlobal('fetch', fetch)
  const raw = JSON.parse(serializeDoc(createDocument({ width: 200, height: 200 })))
  raw.defaultShape = {
    fill: '#ff0000',
    fillImage: { src: 'https://outside.example/track.svg', mode: 'stretch' },
    backgroundColor: 'red;background-image:url(https://outside.example/style.svg)',
  }
  editor.loadDoc(parseGladOfficeFile(JSON.stringify(raw)))
  insertElements([createShape({ width: 80, height: 80 })])
  const svg = await withRenderedPage(editor.page, 200, 200, (node) => domToForeignObjectSvg(node))
  expect(fetch.mock.calls).toEqual([])
  expect(new XMLSerializer().serializeToString(svg)).not.toContain('outside.example')
  expect(editor.doc.defaultShape).toEqual({ fill: '#ff0000' })
  const saved = parseGladOfficeFile(serializeDoc(editor.doc))
  expect(saved.pages[0]!.elements[0]).toMatchObject({ type: 'shape', fill: '#ff0000' })
  expect(serializeDoc(saved)).not.toContain('outside.example')
})
