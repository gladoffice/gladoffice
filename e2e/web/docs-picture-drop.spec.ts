// SPDX-License-Identifier: Apache-2.0
// Drops on a Docs page (docs/spec/shell.md, File drop zones): the page is a zone for the
// pictures Docs inserts, so a picture lands where it is dropped; any other file still
// opens in its own tab.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Locator } from '@playwright/test'
import { editor, fallbackFileApis, repoRoot } from './helpers'

const png = readFileSync(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/pic.png'))
const docx = readFileSync(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/matrix.docx'))

/** a file dragged from the system and dropped on `target`, at the end of its line */
async function dropOn(target: Locator, name: string, type: string, bytes: Buffer) {
  await target.evaluate(
    (element, { name, type, bytes }) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], name, { type }))
      const box = element.getBoundingClientRect()
      const at = { clientX: box.right - 4, clientY: box.y + box.height / 2 }
      for (const kind of ['dragenter', 'dragover', 'drop'])
        element.dispatchEvent(
          new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data, ...at }),
        )
    },
    { name, type, bytes: [...bytes] },
  )
}

test('a picture dropped on a Docs page is inserted where it lands; a document dropped there opens in its own tab', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/#/new/docs')
  const docs: FrameLocator = await editor(page, 'docs')
  const body = docs.locator('.ProseMirror').first()
  await body.click()
  await page.keyboard.type('First paragraph')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second paragraph')
  const second = body.locator('p', { hasText: 'Second paragraph' })
  await dropOn(second, 'pic.png', 'image/png', png)
  // inserted where it was dropped: after the second paragraph's text, not at the caret or the top
  await expect(body.locator('img')).toHaveCount(1)
  await expect(body).toContainText('Second paragraph')
  const order = await body.evaluate((root) => {
    const img = root.querySelector('img')!
    const at = (text: string) =>
      [...root.querySelectorAll('p')].find((p) => p.textContent?.includes(text))!
    const after = (node: Node) =>
      !!(node.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING)
    return [after(at('First paragraph')), after(at('Second paragraph'))]
  })
  expect(order).toEqual([true, true])
  await expect(page.locator('.tab')).toHaveCount(1)

  await dropOn(
    second,
    'matrix.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    docx,
  )
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('matrix')
  // the first document keeps its one picture
  const first = page.frameLocator('iframe[data-editor-kind="docs"]').first()
  await expect(first.locator('.ProseMirror').first().locator('img')).toHaveCount(1)
})
