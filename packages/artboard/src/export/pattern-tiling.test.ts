// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An ornament edge is one SVG picture whose <pattern> repeats the piece (stylepick's engine,
// docs/spec/stylepick.md 5.8.6): the canvas, the SVG export and the rasteriser (which renders
// with the canvas) all hand the browser that same SVG, so its tiling draws the same in each.
import { afterEach, beforeAll, expect, it } from 'vitest'
import type { ArtboardDocument, ImageElement } from '../types'
import { createDocument, createImage, createPage } from '../utils/factory'
import { withRenderedPage } from './rasterize'
import { pageToSvg } from './svg'

const piece =
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="20" viewBox="0 0 120 10"><circle cx="5" cy="5" r="2" fill="#aa3322"/></svg>'
const edge =
  '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="20" viewBox="0 0 600 20">' +
  `<defs><pattern id="edge" patternUnits="userSpaceOnUse" width="240" height="20">${piece}</pattern></defs>` +
  '<rect width="600" height="20" fill="url(#edge)"/></svg>'
const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(edge)}`

function doc(): ArtboardDocument {
  const d = createDocument({ width: 1000, height: 600, name: 'Edge' })
  const page = createPage()
  const image: ImageElement = {
    ...createImage({ src, x: 100, y: 500, width: 600, height: 20 }),
    naturalAspect: 30,
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
  }
  page.elements = [{ ...image, deco: 'ornament', ornamentKind: 'edge' }]
  d.pages = [page]
  return d
}

beforeAll(() => {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
  // jsdom loads no pictures: count them as loaded
  Object.defineProperty(HTMLImageElement.prototype, 'complete', { get: () => true })
})
afterEach(() => document.body.replaceChildren())

it('the SVG export embeds the edge picture as it is, box for box', () => {
  const svg = pageToSvg(doc(), 0)
  const href =
    /<image href="([^"]+)" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/.exec(svg)
  expect(href?.[1]?.replace(/&amp;/g, '&')).toBe(src)
  expect(href?.slice(4).map(Number)).toEqual([600, 20])
})

it('the canvas (and so the rasteriser) draws the same picture', async () => {
  const d = doc()
  const shown = await withRenderedPage(d.pages[0]!, d.width, d.height, async (node) =>
    [...node.querySelectorAll('img')].map((img) => img.getAttribute('src')),
  )
  expect(shown).toContain(src)
})
