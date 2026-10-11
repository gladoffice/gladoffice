// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Exports draw a page offscreen with the canvas's own renderer (docs/spec/editors.md, Charts).
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { createChart } from '../chart/data'
import { createPage } from '../utils/factory'
import { withRenderedPage } from './rasterize'

// the chart layout arrives late, as a lazily loaded chunk does
vi.mock('@gladoffice/pptx-artboard/chart', async () => {
  await new Promise((resolve) => setTimeout(resolve, 200))
  return { chartToSvg: () => '<svg data-drawn-chart></svg>' }
})

beforeAll(() => {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
})
afterEach(() => document.body.replaceChildren())

it('a page exported before its chart renderer loaded still has its chart', async () => {
  const page = createPage()
  page.elements = [createChart({ type: 'column' })]
  const drawn = await withRenderedPage(page, 1920, 1080, async (node) =>
    Boolean(node.querySelector('[data-chart] [data-drawn-chart]')),
  )
  expect(drawn).toBe(true)
})
