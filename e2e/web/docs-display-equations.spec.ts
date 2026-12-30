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

async function open(page: Page, bodyXml: string, extraStylesXml?: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    'Equations.docx',
    Buffer.from(await buildDocx({ bodyXml, extraStylesXml })),
    DOCX,
  )
  return (await editor(page, 'docs')).locator('.editor-scroll .tiptap')
}

type Box = { x: number; y: number; width: number; height: number }
/** the boxes of what `root` holds, read at one moment: the pages still move while a file opens */
const boxes = (root: Locator, selector: string) =>
  root.evaluate(
    (el, selector) =>
      [el, ...el.querySelectorAll(selector)].map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect()
        return { x, y, width, height }
      }),
    selector,
  )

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
  const [p, x] = (await boxes(mixed, 'math')) as [Box, Box]
  expect(Math.abs(x.x + x.width / 2 - (p.x + p.width / 2))).toBeLessThan(2)
  expect(Math.abs(x.y + x.height / 2 - (p.y + p.height / 2))).toBeLessThan(p.height / 6)
  expect(p.height).toBeLessThan((await boxes(plain, 'math'))[0]!.height * 1.3)
  // m:jc left
  const [q, y] = (await boxes(left, 'math')) as [Box, Box]
  expect(y.x - q.x).toBeLessThan(4)
})

test('an equation left alone in an indented paragraph is centred on one line', async ({ page }) => {
  const indented = (ind: string, token: string) =>
    `<w:p><w:pPr><w:ind ${ind}/></w:pPr><m:oMath><m:r><m:t>${token}</m:t></m:r></m:oMath>` +
    `${text('<w:t>Q</w:t>')}</w:p>`
  const doc = await open(
    page,
    indented('w:firstLine="1440"', 'x') +
      indented('w:left="1440" w:hanging="1440"', 'y') +
      `<w:p>${text('<w:t>Plain</w:t>')}</w:p>`,
  )
  const paragraphs = doc.locator('p')
  await expect(doc.locator('math')).toHaveCount(2)
  for (const i of [0, 1]) {
    const paragraph = paragraphs.nth(i)
    await paragraph.click()
    await page.keyboard.press('End')
    await page.keyboard.press('Backspace')
    await expect(paragraph.locator('.doc-inline-math')).toHaveAttribute('data-display', 'center')
    // the pages are laid out again after the edit
    await expect(async () => {
      const [p, math] = (await boxes(paragraph, 'math')) as [Box, Box]
      expect(Math.abs(math.x + math.width / 2 - (p.x + p.width / 2))).toBeLessThan(2)
      expect(p.height).toBeLessThan((await boxes(paragraphs.nth(2), 'math'))[0]!.height * 1.5)
    }).toPass()
  }
})

test('every display equation has at least a line of text to itself', async ({ page }) => {
  const r = (token: string) => `<m:r><m:t>${token}</m:t></m:r>`
  const fraction = `<m:f><m:num>${r('a')}</m:num><m:den>${r('b')}</m:den></m:f>`
  const tall = display('q').replace(r('q'), fraction)
  const paragraphs = [
    text('<w:t>Plain</w:t>'),
    display('x'),
    display('x') + display('y'),
    display('x', 'left') + display('a+b+c', 'left'),
    tall + tall,
  ]
  const doc = await open(page, paragraphs.map((inner) => `<w:p>${inner}</w:p>`).join(''))
  await expect(doc.locator('math')).toHaveCount(7)
  const [plain, one, two, left, fractions] = (await doc.evaluate((el) =>
    [...el.querySelectorAll('p, .doc-protected-formula')].map((block) => ({
      height: block.getBoundingClientRect().height,
      maths: [...block.querySelectorAll('math')].map((math) => {
        const { x, y } = math.getBoundingClientRect()
        return { x, y }
      }),
    })),
  )) as { height: number; maths: Pick<Box, 'x' | 'y'>[] }[]
  const line = plain!.height
  const step = (block: typeof plain) => block!.maths[1]!.y - block!.maths[0]!.y
  expect(Math.abs(one!.height - line)).toBeLessThan(2)
  expect(Math.abs(two!.height - 2 * line)).toBeLessThan(4)
  expect(step(two)).toBeGreaterThan(line * 0.9)
  // m:jc left: both start at the same edge, whatever their widths
  expect(Math.abs(left!.maths[1]!.x - left!.maths[0]!.x)).toBeLessThan(2)
  // a taller equation has a taller line; the block tells, as Firefox gives `math` a text box
  expect(fractions!.height).toBeGreaterThan(2 * line + 8)
  expect(Math.abs(step(fractions) - fractions!.height / 2)).toBeLessThan(2)
})

test('display equations take the spacing of their paragraph and its style', async ({ page }) => {
  const styles =
    '<w:style w:type="paragraph" w:styleId="Wide"><w:name w:val="Wide"/><w:pPr>' +
    '<w:spacing w:before="480" w:after="240" w:line="480" w:lineRule="auto"/><w:jc w:val="both"/>' +
    '</w:pPr></w:style>'
  const wide = '<w:pStyle w:val="Wide"/>'
  const direct = '<w:spacing w:before="240" w:after="0" w:line="720" w:lineRule="exact"/>'
  const doc = await open(
    page,
    [wide, wide + direct, direct]
      .flatMap((pPr) => [text('<w:t>Plain</w:t>'), display('x')].map((inner) => [pPr, inner]))
      .map(([pPr, inner]) => `<w:p><w:pPr>${pPr}</w:pPr>${inner}</w:p>`)
      .join(''),
    styles,
  )
  await expect(doc.locator('math')).toHaveCount(3)
  await expect(async () => {
    const blocks = await doc.evaluate((el) =>
      [...el.querySelectorAll('p, .doc-protected-formula')].map((block) => {
        const { height, x, width } = block.getBoundingClientRect()
        const math = block.querySelector('math')?.getBoundingClientRect()
        const { marginTop, marginBottom } = getComputedStyle(block)
        const aside = math && Math.abs(math.x + math.width / 2 - (x + width / 2))
        return { height, marginTop, marginBottom, aside }
      }),
    )
    expect(blocks).toHaveLength(6)
    for (const i of [0, 2, 4]) {
      const [line, equation] = [blocks[i]!, blocks[i + 1]!]
      expect(Math.abs(equation.height - line.height)).toBeLessThan(3)
      expect(equation.marginTop).toBe(line.marginTop)
      expect(equation.marginBottom).toBe(line.marginBottom)
      expect(equation.aside).toBeLessThan(2)
    }
    expect(blocks[1]!.marginTop).toBe('32px')
    expect(blocks[3]!.marginTop).toBe('16px')
  }).toPass()
})

test('two display equations in a paragraph each show Edit on their own line', async ({ page }) => {
  const doc = await open(page, `<w:p>${display('x')}${display('y')}</w:p>`)
  const maths = doc.locator('.doc-formula-math math')
  const buttons = doc.locator('.doc-formula-edit')
  await expect(maths).toHaveCount(2)
  await expect(buttons).toHaveCount(2)
  const [tops, mathTops] = await doc.evaluate((el) =>
    ['.doc-formula-edit', '.doc-formula-math math'].map((selector) =>
      [...el.querySelectorAll(selector)].map((node) => node.getBoundingClientRect().y),
    ),
  )
  expect(Math.abs(tops![1]! - tops![0]! - (mathTops![1]! - mathTops![0]!))).toBeLessThan(2)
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
