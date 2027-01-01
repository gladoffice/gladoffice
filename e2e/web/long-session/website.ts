// SPDX-License-Identifier: Apache-2.0
// A website of several pages in auto layout, edited at the design's width and the phone's.
import {
  createDocument,
  createGroup,
  createPage,
  createShape,
  createText,
} from '../../../packages/artboard/src/utils/factory'
import type { AutoLayout } from '../../../packages/artboard/src/types'
import { gladBytes } from '../glad-file'
import type { EditorRoot } from '../helpers'
import { choose, drawn, ordinary, ready } from './artboard'
import { near } from './pixels'
import { still, type At, type Session } from './session'

const layout = (direction: AutoLayout['direction'], space: number): AutoLayout => ({
  direction,
  gap: space,
  padding: { t: space, r: space, b: space, l: space },
  align: 'start',
  justify: 'start',
})
const fill = { width: 'fill' } as const

function sitePage(name: string) {
  const card = (n: number) =>
    createGroup({
      name: `Card ${n}`,
      width: 400,
      height: 200,
      autoLayout: layout('column', 12),
      layout: { width: 'fill', height: 'hug' },
      children: [
        createShape({ width: 300, height: 90, fill: '#4b8bf2' }),
        createText({ text: `${name} ${n}`, fontSize: 24, width: 300, layout: fill }),
      ],
    })
  return {
    ...createPage(),
    autoLayout: layout('column', 32),
    elements: [
      createText({ text: name, fontSize: 64, width: 900, layout: fill }),
      createGroup({
        name: 'Cards',
        width: 1200,
        height: 260,
        autoLayout: layout('row', 24),
        layout: { width: 'fill', height: 'hug' },
        responsive: { phone: { autoLayout: { direction: 'column' } } },
        children: [card(1), card(2), card(3)],
      }),
    ],
  }
}

const thumbs = (root: EditorRoot) => root.locator('[data-page-strip] [data-page-thumb]')
const widths = (root: EditorRoot) => root.locator('[data-width-switch] [data-width]')
const field = (root: EditorRoot) => root.locator('[data-preview-width]')
async function showAt(root: EditorRoot, width: 'desktop' | 'tablet' | 'phone') {
  await root.locator(`[data-width-switch] [data-width="${width}"]`).click()
}

export const website: Session = {
  kind: 'design',
  title: 'website',
  name: 'session-website.glad',
  bytes() {
    const doc = createDocument({ width: 1440, height: 900, name: 'Session' })
    return gladBytes({ ...doc, kind: 'site', pages: ['Home', 'Work', 'Contact'].map(sitePage) })
  },
  ready,
  edits: {
    ...ordinary,
    visit: [
      3,
      async (at) =>
        thumbs(at.root)
          .nth(at.pick(await thumbs(at.root).count()))
          .click(),
    ],
    width: [3, (at) => showAt(at.root, (['desktop', 'tablet', 'phone'] as const)[at.pick(3)]!)],
    // gone at one width, still there at the others
    hide: [
      1,
      async (at) => {
        await showAt(at.root, 'phone')
        if (!(await choose(at))) return
        await at.root.locator('[data-toolbar-layout]').click()
        await at.root.getByRole('switch', { name: 'Hide on phone' }).click()
        await at.page.keyboard.press('Escape')
      },
    ],
    page: [
      1,
      async (at: At) => {
        const count = await thumbs(at.root).count()
        if (count < 5) await at.page.keyboard.press('Control+m')
        else {
          const row = at.root.locator('[data-page-strip] .page-row').nth(at.pick(count))
          await row.hover()
          await row.locator('.page-btn.delete').click()
        }
      },
    ],
  },
  // the editor keeps a measured text height until it is half a pixel off, and a column adds them up
  alike: near(2),
  // every page at two widths, and then the one that was on the canvas again
  async shows(_page, root) {
    const pages = await thumbs(root).count()
    const at = await thumbs(root).evaluateAll((all) =>
      all.findIndex((thumb) => thumb.getAttribute('aria-current') === 'true'),
    )
    const width = await field(root).inputValue()
    const seen: string[] = []
    for (let i = 0; i < pages; i++) {
      await thumbs(root).nth(i).click()
      for (const wide of ['desktop', 'phone'] as const) {
        await showAt(root, wide)
        seen.push(`page ${i + 1}, ${wide}\n${await still(() => drawn(root))}`)
      }
    }
    await thumbs(root).nth(at).click()
    for (const button of await widths(root).all()) {
      await button.click()
      if ((await field(root).inputValue()) === width) break
    }
    return seen.join('\n')
  },
}
