// SPDX-License-Identifier: Apache-2.0
// Display equations that share a paragraph, with text (docs/spec/docs-word-fidelity.md, 6) or
// with each other (docs/spec/equations.md, 2).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const text = (inner: string) => `<w:r>${inner}</w:r>`
const display = (token: string, jc = 'centerGroup') =>
  `<m:oMathPara><m:oMathParaPr><m:jc m:val="${jc}"/></m:oMathParaPr>` +
  `<m:oMath><m:r><m:t>${token}</m:t></m:r></m:oMath></m:oMathPara>`

async function open(page: Page, bodyXml: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Equations.docx', Buffer.from(await buildDocx({ bodyXml })), DOCX)
  return (await editor(page, 'docs')).locator('.editor-scroll .tiptap')
}

const box = async (locator: Locator) => (await locator.boundingBox())!

test('a display equation beside text takes a line of its own', async ({ page }) => {
  const br = '<w:br/>'
  const doc = await open(
    page,
    `<w:p>${text(`<w:t>Before</w:t>${br}`)}${display('x')}${text(`${br}<w:t>After</w:t>`)}</w:p>` +
      `<w:p>${text(`<w:t>Left</w:t>${br}`)}${display('y', 'left')}</w:p>` +
      `<w:p>${text(`<w:t>One</w:t>${br}<w:t>Two</w:t>${br}<w:t>Three</w:t>`)}</w:p>`,
  )
  const paragraphs = doc.locator('p')
  const [mixed, left, plain] = [0, 1, 2].map((i) => paragraphs.nth(i)) as [
    Locator,
    Locator,
    Locator,
  ]
  await expect(mixed.locator('math')).toBeVisible()
  // centred, on the second of three lines: the breaks around it add no empty line
  const [p, x] = [await box(mixed), await box(mixed.locator('math'))]
  expect(Math.abs(x.x + x.width / 2 - (p.x + p.width / 2))).toBeLessThan(2)
  expect(Math.abs(x.y + x.height / 2 - (p.y + p.height / 2))).toBeLessThan(p.height / 6)
  expect(p.height).toBeLessThan((await box(plain)).height * 1.3)
  // m:jc left
  const [q, y] = [await box(left), await box(left.locator('math'))]
  expect(y.x - q.x).toBeLessThan(4)
})

test('two display equations in a paragraph each show Edit on their own line', async ({ page }) => {
  const doc = await open(page, `<w:p>${display('x')}${display('y')}</w:p>`)
  const maths = doc.locator('.doc-formula-math math')
  const buttons = doc.locator('.doc-formula-edit')
  await expect(maths).toHaveCount(2)
  await expect(buttons).toHaveCount(2)
  const tops = [await box(buttons.nth(0)), await box(buttons.nth(1))].map((b) => b.y)
  const mathTops = [await box(maths.nth(0)), await box(maths.nth(1))].map((b) => b.y)
  expect(Math.abs(tops[1]! - tops[0]! - (mathTops[1]! - mathTops[0]!))).toBeLessThan(2)
  await maths.nth(1).hover()
  await expect(buttons.nth(1)).toHaveCSS('opacity', '1')
  const dialog = (await editor(page, 'docs')).locator('.equation-modal')
  // the LaTeX reader loads after the editor: until then a click opens nothing
  await expect(async () => {
    await buttons.nth(1).click()
    await expect(dialog).toBeVisible({ timeout: 1000 })
  }).toPass()
  await expect(dialog.locator('input').first()).toHaveValue('y')
  await dialog.locator('input').first().fill('z^2')
  await dialog.locator('.gladoffice-dialog-primary').click()
  await expect(maths.nth(1)).toHaveText('z2')
  await expect(maths.nth(0)).toHaveText('x')
})
