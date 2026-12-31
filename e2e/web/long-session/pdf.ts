// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { measure, type EditorRoot } from '../helpers'
import { paragraphsPdf } from '../pdf-helpers'
import { fields, near } from './pixels'
import type { At, Session } from './session'

const first = (root: EditorRoot) => root.getByTestId('page-0')

/** Two clicks on one tab soon after each other fold the ribbon. */
async function tab({ root }: At, id: string) {
  const it = root.getByTestId(id)
  if ((await it.getAttribute('aria-selected')) !== 'true') await it.click()
}
async function review(at: At, tool: string) {
  await tab(at, 'tab-review')
  await at.root.getByTestId(`tool-${tool}`).click()
}
async function drag(at: At) {
  const box = await measure(first(at.root))
  // the part of the page that is in the window
  const point = () =>
    [box.x + 40 + at.pick(box.width - 80), Math.max(box.y, 0) + 200 + at.pick(300)] as const
  await at.page.mouse.move(...point())
  await at.page.mouse.down()
  await at.page.mouse.move(...point(), { steps: 5 })
  await at.page.mouse.up()
}

export const pdf: Session = {
  kind: 'pdf',
  name: 'session.pdf',
  bytes: () => readFileSync(paragraphsPdf),
  ready: async (_page, root) => expect(first(root).locator('canvas').first()).toBeVisible(),
  edits: {
    box: [
      4,
      async (at) => {
        await review(at, ['rect', 'ink'][at.pick(2)]!)
        await drag(at)
      },
    ],
    erase: [
      2,
      async (at) => {
        const marks = at.root.locator('[data-testid^="annot-0-"]')
        await tab(at, 'tab-home')
        // the Hand tool chooses comments, Select the page's text
        await at.root.getByTestId('tool-hand').click()
        const count = await marks.count()
        if (!count) return
        await marks.nth(at.pick(count)).click({ force: true })
        await at.page.keyboard.press('Delete')
      },
    ],
    text: [
      8,
      async (at) => {
        await tab(at, 'tab-edit')
        const runs = at.root.locator('[data-testid^="pdf-editor-run-"]')
        await runs.first().waitFor()
        // a typed text may lie over its neighbour: then that one is chosen
        await runs.nth(at.pick(Math.min(12, await runs.count()))).click({ force: true })
        await at.page.keyboard.press('End')
        if (at.pick(3)) await at.page.keyboard.type([' river', ' stone', ' and 12'][at.pick(3)]!)
        else await at.page.keyboard.press('Control+Backspace')
        await at.page.keyboard.press('Escape')
      },
    ],
  },
  // the document's history holds 20 steps, and a shape after a typed text is two of them
  undoable: 10,
  // another tab may draw the page at another zoom
  alike: near(6),
  // the page as drawn
  async shows(_page, root) {
    const drawn = await fields(first(root).locator('canvas').first())
    return `pages:${await root.getByTestId('page-count').textContent()} ${drawn}`
  },
}
