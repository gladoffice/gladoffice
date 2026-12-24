// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { insertSlideWithLayout, listSlideLayouts, openPptx } from '../../src/glad'
import { parsePlaceholderMap, resolvePlaceholderTransform } from '../../src/placeholder'

const here = dirname(fileURLToPath(import.meta.url))

// PowerPoint's own layouts leave the frame of a title or body like the master's out
it("a placeholder without a frame has the frame of its master's placeholder", async () => {
  const opened = await openPptx(
    readFileSync(join(here, '../../../../fixtures/slides/10-notes-sections-links.pptx')),
  )
  const layout = listSlideLayouts(opened.archive).find((l) => l.layoutType === 'obj')!
  expect(opened.archive.readText(layout.path)).not.toMatch(/type="title"[\s\S]*?<a:off/)
  const master = parsePlaceholderMap(opened.archive.readText('ppt/slideMasters/slideMaster1.xml')!)
  const frame = (type: string) => resolvePlaceholderTransform(undefined, master, type, '')!.offset
  expect(layout.placeholders).toMatchObject([
    { type: 'title', idx: '', ...frame('title') },
    { type: '', idx: '1', ...frame('body') },
  ])
  // the master's date, footer and slide number stay out
  const slide = insertSlideWithLayout(opened, 0, layout.path)!
  expect(slide.elements.map((e) => e.transform.offset)).toMatchObject([
    frame('title'),
    frame('body'),
  ])
})
