// SPDX-License-Identifier: Apache-2.0
// Several moments of one film (docs/spec/video.md, 6, render --time).
import { expect, it, vi } from 'vitest'
import type * as TimelineModule from '@gladoffice/artboard/animation/timeline'
import { createDocument, createPage } from '@gladoffice/artboard/utils/factory'

const built = vi.hoisted(() => ({ pages: 0 }))
vi.mock('@gladoffice/artboard/animation/timeline', async (original) => {
  const real = await original<typeof TimelineModule>()
  return {
    ...real,
    buildTimeline: (...args: Parameters<typeof real.buildTimeline>) => {
      built.pages++
      return real.buildTimeline(...args)
    },
  }
})

it("a film's timelines are compiled once for all the moments drawn of it", async () => {
  const { planOf, timelineOf } = await import('../src/design-page-plan')
  const doc = { ...createDocument({ width: 960, height: 540 }), kind: 'video' as const }
  doc.pages = [createPage(), createPage()]
  const first = await planOf(doc, 5000)
  const shown = timelineOf(doc, doc.pages[1]!)
  const compiled = built.pages
  expect(compiled).toBeGreaterThan(0)
  for (let k = 0; k < 3; k++) {
    expect(await planOf(doc, 5000)).toBe(first)
    expect(timelineOf(doc, doc.pages[1]!)).toBe(shown)
  }
  expect(built.pages).toBe(compiled)
  // another document has its own
  expect(await planOf({ ...doc }, 5000)).not.toBe(first)
})
