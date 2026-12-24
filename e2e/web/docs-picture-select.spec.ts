// SPDX-License-Identifier: Apache-2.0
// Selecting pictures with the mouse (docs/spec/docs-picture-tab-ui.md): run pictures show
// the selection frame, a behind-text picture selects where no glyph is hit, and a right
// click selects the picture before its menu opens, so the menu's items are active. Arrange
// stacks a run picture against a block picture, and the Position gallery places one.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { resolve } from 'node:path'
import { dropFile, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'
import { subEditorPicturesDocx } from '../../apps/docs/tests/helpers/sub-editor-pictures'

test.slow()

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

async function open(
  page: Page,
  fixture: string,
  bytes?: Uint8Array | Buffer,
): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    fixture,
    bytes ?? (await readFile(resolve(repoRoot, 'fixtures/docs', fixture))),
    DOCX,
  )
  const root = await editor(page, 'docs')
  await expect(root.locator('.editor-scroll .tiptap img[src^="data:image/"]').first()).toBeVisible()
  return root
}

const centre = async (el: Locator) => {
  await el.scrollIntoViewIfNeeded()
  const box = (await el.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

// a point on the picture that no glyph of the text above it covers, in page coordinates
const offGlyphPoint = async (img: Locator) => {
  await img.scrollIntoViewIfNeeded()
  const box = (await img.boundingBox())!
  const offset = await img.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const onGlyph = (x: number, y: number) => {
      const range = document.caretRangeFromPoint(x, y)
      const node = range?.startContainer
      if (!range || !(node instanceof Text)) return false
      const probe = document.createRange()
      probe.setStart(node, Math.max(0, range.startOffset - 1))
      probe.setEnd(node, Math.min(node.length, range.startOffset + 1))
      return [...probe.getClientRects()].some(
        (c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom,
      )
    }
    // whole pixels: Firefox's mouse events carry whole-pixel coordinates, so a point found
    // between pixels can land on a glyph's edge when the click arrives
    for (let y = Math.ceil(r.top) + 4; y < r.bottom - 4; y += 3)
      for (let x = Math.ceil(r.left) + 4; x < r.right - 4; x += 5)
        if (!onGlyph(x, y) && !document.elementFromPoint(x, y)?.closest('img'))
          return { x: x - r.left, y: y - r.top }
    return null
  })
  return offset && { x: box.x + offset.x, y: box.y + offset.y }
}

// the picture's own node is the selected one (a run picture, or the block holding it)
const expectSelected = (picture: Locator) =>
  expect
    .poll(() =>
      picture.evaluate((el) => {
        const node = el.closest('.ProseMirror-selectednode')
        return !!node?.matches('img, .doc-inline-img-anchor, .doc-protected')
      }),
    )
    .toBe(true)

const menuItems = (root: FrameLocator) =>
  root
    .locator('.ctx-menu button[data-menu-id]')
    .evaluateAll((buttons) =>
      Object.fromEntries(
        buttons.map((b) => [
          (b as HTMLButtonElement).dataset.menuId,
          !(b as HTMLButtonElement).disabled,
        ]),
      ),
    )

test('Docs run pictures show a selection frame and a behind-text picture selects where no text is hit', async ({
  page,
}) => {
  const root = await open(page, '07-images-floating.docx')
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  await expectSelected(square)
  await expect(square).toHaveCSS('outline-style', 'solid')
  // the first selection brings the picture tab, whose ribbon can move the page
  await expect(
    root.getByTestId('docs-picture-format').locator('[data-command="picture.ribbonRotateRight"]'),
  ).toBeEnabled()

  const behind = root.locator('img.doc-inline-img--behind')
  await behind.scrollIntoViewIfNeeded()
  const point = await offGlyphPoint(behind)
  expect(point).not.toBeNull()
  await page.mouse.click(point!.x, point!.y)
  await expectSelected(behind)
  await expect(behind).toHaveCSS('outline-style', 'solid')
})

for (const fixture of ['06-images-inline.docx', '07-images-floating.docx'])
  test(`Docs right click on an unselected picture selects it and opens an active menu (${fixture})`, async ({
    page,
  }) => {
    const root = await open(page, fixture)
    const pictures =
      fixture === '06-images-inline.docx'
        ? [
            root.locator('.tiptap img.doc-protected-img').first(),
            root.locator('.tiptap p > img.doc-inline-img').first(),
          ]
        : [
            root.locator('img.doc-inline-img--wrap-square-right'),
            root.locator('img.doc-inline-img--behind'),
          ]
    for (const picture of pictures) {
      const behind = await picture.evaluate((el) => el.classList.contains('doc-inline-img--behind'))
      await picture.scrollIntoViewIfNeeded()
      const at = behind ? (await offGlyphPoint(picture))! : await centre(picture)
      await page.mouse.click(at.x, at.y, { button: 'right' })
      await expect(root.locator('.ctx-menu')).toBeVisible()
      await expectSelected(picture)
      // the menu answers that selection: the release of the right button changed nothing
      await page.waitForTimeout(300)
      const items = await menuItems(root)
      expect(items, JSON.stringify(items)).toMatchObject({
        viewImage: true,
        saveImage: true,
        cut: true,
        copy: true,
      })
      await page.keyboard.press('Escape')
      await expect(root.locator('.ctx-menu')).toHaveCount(0)
      // the first selection brings the picture tab, whose ribbon can move the page
      await expect(
        root
          .getByTestId('docs-picture-format')
          .locator('[data-command="picture.ribbonRotateRight"]'),
      ).toBeEnabled()
    }
  })

test('Docs right click inside a text selection keeps it', async ({ page }) => {
  const root = await open(page, '07-images-floating.docx')
  const paragraph = root.locator('.tiptap p', {
    hasText: 'Maintenance spending stayed within budget',
  })
  await paragraph.scrollIntoViewIfNeeded()
  await paragraph.dblclick({ position: { x: 40, y: 8 } })
  const selected = () => paragraph.evaluate(() => getSelection()?.toString() ?? '')
  const before = await selected()
  expect(before.trim().length).toBeGreaterThan(0)
  await paragraph.click({ position: { x: 40, y: 8 }, button: 'right' })
  await expect(root.locator('.ctx-menu')).toBeVisible()
  await page.waitForTimeout(300)
  expect(await selected()).toBe(before)
  const items = await menuItems(root)
  expect(items, JSON.stringify(items)).toMatchObject({ cut: true, copy: true })
})

test('Docs a run picture resizes with its handles and takes the Image Format tab', async ({
  page,
}) => {
  const root = await open(page, '07-images-floating.docx')
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  const handles = root.locator('.doc-run-pic-frame:not([hidden]) .img-resize-handle')
  await expect(handles).toHaveCount(8)
  const tab = root.getByTestId('docs-picture-format')
  await expect(tab.locator('[data-command="picture.ribbonRotateRight"]')).toBeEnabled()
  await expect(tab.locator('[data-command="picture.align-center"]')).toBeEnabled()
  const before = (await square.boundingBox())!
  const corner = (await root.locator('.doc-run-pic-frame .img-resize-handle-sw').boundingBox())!
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await page.mouse.down()
  await page.mouse.move(corner.x - 60, corner.y + 40, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => (await square.boundingBox())?.width ?? NaN)
    .toBeGreaterThan(before.width + 20)
  await expectSelected(square)
  await tab.locator('[data-command="picture.ribbonRotateRight"]').click()
  await expect(square).toHaveAttribute('style', /rotate\(90deg\)/)
  // one undo step each: the rotation, then the resize
  await page.keyboard.press('ControlOrMeta+z')
  await expect(square).not.toHaveAttribute('style', /rotate/)
  await page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(async () => Math.round((await square.boundingBox())?.width ?? NaN))
    .toBe(Math.round(before.width))
})

test('Docs a floating picture drags to a new place that saves and reopens there, and undo puts it back', async ({
  page,
}, testInfo) => {
  const root = await open(page, '07-images-floating.docx')
  // the picture's place on the paper (none while a redraw replaces it, so a poll asks again),
  // both boxes read at once: the Image Format tab fills in after the click and moves the
  // paper down, on Windows between two separate reads
  const placeOf = (selector: string) =>
    root.locator('body').evaluate((body, selector) => {
      const img = body.querySelector(selector)?.getBoundingClientRect()
      const sheet = body.querySelector('.page-wrap')!.getBoundingClientRect()
      return img?.width ? { x: img.left - sheet.left, y: img.top - sheet.top } : { x: NaN, y: NaN }
    }, selector)
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  await expect(
    root.getByTestId('docs-picture-format').locator('[data-command="picture.ribbonRotateRight"]'),
  ).toBeEnabled()
  const start = await placeOf('img.doc-inline-img--wrap-square-right')
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x - 120, at.y + 30, { steps: 6 })
  await page.mouse.up()
  const picture = 'img[data-inline-image][src]'
  // the drop redraws the picture, which has no box for a moment
  await expect(root.locator(picture).first()).toBeVisible()
  let moved = start
  await expect
    .poll(async () => Math.round((moved = await placeOf(picture)).x))
    .toBe(Math.round(start.x - 120))
  expect(Math.abs(moved.y - (start.y + 30))).toBeLessThan(3)
  // Alt+arrow: one pixel
  await page.keyboard.press('Alt+ArrowRight')
  await expect
    .poll(async () => Math.round((await placeOf(picture)).x))
    .toBe(Math.round(moved.x + 1))
  const { bytes } = await saveDownload(page, testInfo, 'Moved.docx', 'docx')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => Math.round((await placeOf(picture)).x)).toBe(Math.round(start.x))
  await dropFile(page, 'Moved.docx', bytes, DOCX)
  // until its tab is shown, the first document's editor is the open one (a slow machine)
  await expect(page.locator('.tab', { hasText: 'Moved.docx' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  const reopened = await editor(page, 'docs')
  const again = reopened.locator('img[data-inline-image][src]').first()
  await again.scrollIntoViewIfNeeded()
  // the pages settle after the open: the picture against its sheet, both read at once
  const from = (side: 'x' | 'y', at: number) => () =>
    again.evaluate(
      (el, [axis, want]) => {
        const sheet = el.ownerDocument.querySelector('.page-wrap')!.getBoundingClientRect()
        return Math.abs(el.getBoundingClientRect()[axis] - sheet[axis] - want)
      },
      [side, at] as const,
    )
  await expect.poll(from('x', moved.x + 1)).toBeLessThan(2)
  await expect.poll(from('y', moved.y)).toBeLessThan(3)
})

test('Docs Align Left and Center place a floating run picture in its paragraph, and it saves and reopens there', async ({
  page,
}, testInfo) => {
  const root = await open(page, '07-images-floating.docx')
  const square = root.locator('img.doc-inline-img--wrap-square-right')
  const at = await centre(square)
  await page.mouse.click(at.x, at.y)
  const tab = root.getByTestId('docs-picture-format')
  const button = (value: string) => tab.locator(`[data-command="picture.align-${value}"]`)
  await expect(button('right')).toHaveAttribute('aria-pressed', 'true')
  // the picture's left edge from its paragraph's
  const inset = (img: Locator) =>
    img.evaluate((el) => {
      const para = el.closest('p')!.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return {
        left: box.left - para.left,
        centre: box.left + box.width / 2 - para.left - para.width / 2,
      }
    })
  // the wrap side follows the picture's place, so the wrap class changes as it moves
  const picture = root.locator('img[data-inline-image][src]').first()
  await button('left').click()
  await expect.poll(async () => Math.round((await inset(picture)).left)).toBe(0)
  await expect(button('left')).toHaveAttribute('aria-pressed', 'true')
  await button('center').click()
  await expect.poll(async () => Math.round((await inset(picture)).centre)).toBe(0)
  await expect(button('center')).toHaveAttribute('aria-pressed', 'true')
  const { bytes } = await saveDownload(page, testInfo, 'Aligned.docx', 'docx')
  await dropFile(page, 'Aligned.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const again = reopened.locator('img[data-inline-image][src]').first()
  await again.scrollIntoViewIfNeeded()
  await expect.poll(async () => Math.abs((await inset(again)).centre)).toBeLessThan(2)
})

test('a top-and-bottom picture at the start of a paragraph sits where Word puts it', async ({
  page,
}) => {
  const root = await open(page, '07-images-floating.docx')
  const chart = root.locator('img.doc-inline-img--wrap-topBottom')
  await chart.scrollIntoViewIfNeeded()
  // Word's PDF (Word LTSC): the chart's top is 20.8 pt below the top of the heading's glyphs
  const offBy = () =>
    chart.evaluate((el) => {
      const heading = [...document.querySelectorAll('.tiptap p')].find((p) =>
        p.textContent?.startsWith('Top and bottom wrap'),
      )!
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      range.setStart(walker.nextNode()!, 0)
      range.setEnd(range.startContainer, 1)
      const ptPerPx = 595.3 / document.querySelector('.page-wrap')!.getBoundingClientRect().width
      const gap = (el.getBoundingClientRect().top - range.getBoundingClientRect().top) * ptPerPx
      return Math.abs(gap - 20.8)
    })
  await expect.poll(offBy).toBeLessThan(2)
})

// Word's own ranks: the block picture at base + 1 under the run picture at base + 2
const BASE = 251658240
const anchored = (rank: number, rId: string, xEmu: number, id: number) =>
  `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${BASE + rank}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
  `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${xEmu}</wp:posOffset></wp:positionH>` +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
  `<wp:extent cx="1828800" cy="1371600"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Picture ${id}"/>` +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
  `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'

async function overlappingPictures(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(
    await readFile(resolve(repoRoot, 'fixtures/docs', '07-images-floating.docx')),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  const body =
    `<w:p>${anchored(1, 'rId7', 0, 101)}</w:p>` +
    `<w:p><w:r><w:t>A run picture overlaps the block picture.</w:t></w:r>${anchored(2, 'rId8', 914400, 102)}</w:p>` +
    '<w:p><w:r><w:t>After.</w:t></w:r></w:p>'
  zip.file('word/document.xml', xml.replace(/<w:body>[\s\S]*?(?=<w:sectPr>)/, `<w:body>${body}`))
  return zip.generateAsync({ type: 'nodebuffer' })
}

// which picture paints at the centre of the two pictures' overlap
const onTop = (root: FrameLocator) =>
  root.locator('.tiptap img.doc-inline-img').evaluate((run) => {
    const block = document.querySelector('.tiptap img.doc-protected-img')!
    const [a, b] = [run.getBoundingClientRect(), block.getBoundingClientRect()]
    const x = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2
    const y = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2
    const hit = document.elementFromPoint(x, y)
    return hit === run ? 'run' : hit === block ? 'block' : String(hit?.className)
  })

const savedRanks = async (bytes: Buffer) => {
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  return [...xml.matchAll(/relativeHeight="(\d+)"/g)].map((m) => Number(m[1]))
}

test('Docs Send Backward puts a run picture behind an overlapping block picture, and it saves and reopens so', async ({
  page,
}, testInfo) => {
  const root = await open(page, 'Overlap.docx', await overlappingPictures())
  const run = root.locator('.tiptap img.doc-inline-img')
  await expect.poll(() => onTop(root)).toBe('run')
  // the run picture's right part, clear of the block picture
  await run.scrollIntoViewIfNeeded()
  const box = (await run.boundingBox())!
  await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2, { button: 'right' })
  await expectSelected(run)
  await root.locator('.ctx-menu [data-menu-id="arrange"]').hover()
  await root.locator('.ctx-menu [data-menu-id="sendBackward"]').click()
  await expect.poll(() => onTop(root)).toBe('block')

  const { bytes } = await saveDownload(page, testInfo, 'Arranged.docx', 'docx')
  // Word's encoding: the run picture one rank under the block picture
  expect(await savedRanks(bytes)).toEqual([BASE + 1, BASE])
  await dropFile(page, 'Arranged.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  await expect(reopened.locator('.tiptap img.doc-inline-img')).toBeVisible()
  await expect.poll(() => onTop(reopened)).toBe('block')
})

// a header's or a text box's picture is resized in that strip's or box's own editor
async function resizeIn(page: Page, root: FrameLocator, scope: Locator) {
  const picture = scope.locator('img.doc-inline-img')
  const at = await centre(picture)
  await page.mouse.click(at.x, at.y)
  const corner = scope.locator('.doc-run-pic-frame:not([hidden]) .img-resize-handle-se')
  await expect(scope.locator('.doc-run-pic-frame:not([hidden]) .img-resize-handle')).toHaveCount(8)
  // the Image Format tab acts on it; new picture bytes stay with body pictures
  const tab = root.getByTestId('docs-picture-format')
  await expect(tab.locator('[data-command="picture.ribbonRotateRight"]')).toBeEnabled()
  await expect(tab.locator('[data-command="picture.ribbonReplacePicture"]')).toBeDisabled()
  const before = (await picture.boundingBox())!
  const handle = (await corner.boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + 60, handle.y + 30, { steps: 5 })
  await page.mouse.up()
  let width = NaN
  await expect
    .poll(async () => (width = (await picture.boundingBox())?.width ?? NaN))
    .toBeGreaterThan(before.width + 20)
  return width
}

test('Docs a picture in a header and in a text box resizes with its handles, saves and reopens at its new size', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Sub pictures.docx', Buffer.from(await subEditorPicturesDocx()), DOCX)
  const root = await editor(page, 'docs')
  const header = root.locator('.page-wrap .page-hf-header').first()
  await header.dblclick()
  await expect(header.locator('.page-hf-editor img.doc-inline-img')).toBeVisible()
  const headerWidth = await resizeIn(page, root, header)
  await page.keyboard.press('Escape')
  await expect(root.locator('.page-hf-editor')).toHaveCount(0)
  const box = root.locator('.editor-scroll .doc-textbox').first()
  await box.dblclick()
  const boxWidth = await resizeIn(page, root, box)
  const { bytes } = await saveDownload(page, testInfo, 'Sub pictures.docx', 'docx')
  await dropFile(page, 'Sub pictures saved.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const offBy = async (picture: Locator, width: number) => {
    await picture.scrollIntoViewIfNeeded()
    return Math.abs((await picture.boundingBox())!.width - width)
  }
  await expect
    .poll(() => offBy(reopened.locator('.page-wrap .page-hf-header img').first(), headerWidth))
    .toBeLessThan(1.5)
  await expect
    .poll(() => offBy(reopened.locator('.editor-scroll .doc-textbox img').first(), boxWidth))
    .toBeLessThan(1.5)
})

// a square-wrapped run picture opening the document's first paragraph, half an inch below its top
async function squarePictureDocx(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(
    await readFile(resolve(repoRoot, 'fixtures/docs', '07-images-floating.docx')),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  const picture = anchored(0, 'rId7', 0, 101)
    .replace('<wp:wrapNone/>', '<wp:wrapSquare wrapText="bothSides"/>')
    .replace(
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0<',
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>457200<',
    )
  const text = 'The text beside the picture wraps round it. '.repeat(12)
  const body =
    `<w:p>${picture}<w:r><w:t>${text}</w:t></w:r></w:p>` +
    `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  zip.file('word/document.xml', xml.replace(/<w:body>[\s\S]*?(?=<w:sectPr>)/, `<w:body>${body}`))
  return zip.generateAsync({ type: 'nodebuffer' })
}

// the picture's top and right edges from the margin's (A4, 1 in margins), in page pixels
const fromMarginTopRight = (img: Locator) =>
  img.evaluate((el) => {
    const paper = el.closest('.page-wrap')!.getBoundingClientRect()
    const margin = (paper.width * 1440) / 11906
    const box = el.getBoundingClientRect()
    return { top: box.top - paper.top - margin, right: paper.right - margin - box.right }
  })

test("Docs Top right in the Position gallery draws a run picture at the margin's top right, and it saves and reopens there", async ({
  page,
}, testInfo) => {
  const root = await open(page, 'Square.docx', await squarePictureDocx())
  const picture = root.locator('.tiptap img.doc-inline-img')
  const at = await centre(picture)
  await page.mouse.click(at.x, at.y)
  await expectSelected(picture)
  const before = await fromMarginTopRight(picture)
  expect(before.top).toBeGreaterThan(30)
  expect(before.right).toBeGreaterThan(100)
  await root.locator('[data-ribbon-tab="layout"]').click()
  await root.locator('[data-page-menu="arrange-pos"]').click()
  await root.locator('.pos-cell.ph-right.pv-top').click()
  const placed = async (img: Locator) => {
    const { top, right } = await fromMarginTopRight(img)
    return Math.max(Math.abs(top), Math.abs(right))
  }
  await expect.poll(() => placed(picture)).toBeLessThan(2)

  const { bytes } = await saveDownload(page, testInfo, 'Placed.docx', 'docx')
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  expect(xml).toContain(
    '<wp:positionH relativeFrom="margin"><wp:align>right</wp:align></wp:positionH>',
  )
  expect(xml).toContain(
    '<wp:positionV relativeFrom="margin"><wp:align>top</wp:align></wp:positionV>',
  )
  await dropFile(page, 'Placed.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const again = reopened.locator('.tiptap img.doc-inline-img')
  await again.scrollIntoViewIfNeeded()
  await expect.poll(() => placed(again)).toBeLessThan(2)
})

// square-wrapped run pictures at the column's start (an offset of 0 from the column): in a
// paragraph indented 1 in, in a list item and in a paragraph of a style indented 1 in
async function indentedPicturesDocx(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(
    await readFile(resolve(repoRoot, 'fixtures/docs', '07-images-floating.docx')),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  const styles = await zip.file('word/styles.xml')!.async('string')
  zip.file(
    'word/styles.xml',
    styles.replace(
      '</w:styles>',
      '<w:style w:type="paragraph" w:styleId="Indented"><w:name w:val="Indented"/>' +
        '<w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="1440"/></w:pPr></w:style></w:styles>',
    ),
  )
  const picture = (id: number) =>
    anchored(0, 'rId7', 0, id).replace('<wp:wrapNone/>', '<wp:wrapSquare wrapText="bothSides"/>')
  const text = `<w:r><w:t>${'The text beside the picture wraps round it. '.repeat(16)}</w:t></w:r>`
  const body =
    `<w:p><w:pPr><w:ind w:left="1440"/></w:pPr>${picture(101)}${text}</w:p>` +
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${picture(102)}${text}</w:p>` +
    `<w:p><w:pPr><w:pStyle w:val="Indented"/></w:pPr>${picture(103)}${text}</w:p>`
  zip.file('word/document.xml', xml.replace(/<w:body>[\s\S]*?(?=<w:sectPr>)/, `<w:body>${body}`))
  return zip.generateAsync({ type: 'nodebuffer' })
}

// the picture's left edge from the column's (A4, 1 in margins), in document pixels
const fromColumn = (img: Locator) =>
  img.evaluate((el) => {
    // (none until the pages are laid out)
    const paper = el.closest('.page-wrap')?.getBoundingClientRect()
    if (!paper) return Infinity
    const scale = paper.width / (11906 / 15)
    return (el.getBoundingClientRect().left - paper.left) / scale - 96
  })

test('Docs run pictures in an indented paragraph, a list item and an indented style draw, nudge, drag and align from the column, and save and reopen there', async ({
  page,
}, testInfo) => {
  const root = await open(page, 'Indented.docx', await indentedPicturesDocx())
  const pictures = root.locator('.tiptap img.doc-inline-img')
  await expect(pictures).toHaveCount(3)
  const near = (img: Locator, x: number) =>
    expect.poll(async () => Math.abs((await fromColumn(img)) - x)).toBeLessThan(1)
  // drawn at the column's start, not at the indent
  for (const img of await pictures.all()) await near(img, 0)

  // a nudge: 0.1 in from the column
  let at = await centre(pictures.nth(0))
  await page.mouse.click(at.x, at.y)
  await expectSelected(pictures.nth(0))
  await page.keyboard.press('ArrowRight')
  await near(pictures.nth(0), 9.6)

  // a drag: where it is dropped
  at = await centre(pictures.nth(1))
  await page.mouse.click(at.x, at.y)
  await expectSelected(pictures.nth(1))
  const scale = await pictures
    .nth(1)
    .evaluate((el) => el.closest('.page-wrap')!.getBoundingClientRect().width / (11906 / 15))
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 40, at.y, { steps: 5 })
  await page.mouse.up()
  await near(pictures.nth(1), 40 / scale)

  // Align Left: back at the column's start
  at = await centre(pictures.nth(2))
  await page.mouse.click(at.x, at.y)
  await expectSelected(pictures.nth(2))
  await page.keyboard.press('ArrowRight')
  await near(pictures.nth(2), 9.6)
  const left = root
    .getByTestId('docs-picture-format')
    .locator('[data-command="picture.align-left"]')
  await left.click()
  await near(pictures.nth(2), 0)
  await expect(left).toHaveAttribute('aria-pressed', 'true')
  const places = await Promise.all((await pictures.all()).map(fromColumn))

  const { bytes } = await saveDownload(page, testInfo, 'Indented saved.docx', 'docx')
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  // Word's offsets, from the column
  const offsets = [
    ...xml.matchAll(/<wp:positionH relativeFrom="column"><wp:posOffset>(-?\d+)</g),
  ].map((m) => Number(m[1]))
  expect(offsets).toHaveLength(3)
  expect(Math.abs(offsets[0]! - 91440)).toBeLessThan(1000)
  expect(Math.abs(offsets[1]! - (40 / scale) * 9525)).toBeLessThan(1000)
  expect(Math.abs(offsets[2]!)).toBeLessThan(1000)
  await dropFile(page, 'Indented saved.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const again = reopened.locator('.tiptap img.doc-inline-img')
  await expect(again).toHaveCount(3)
  for (const [i, img] of (await again.all()).entries()) {
    await img.scrollIntoViewIfNeeded()
    await near(img, places[i]!)
  }
})

// two text columns; after a column break, a square-wrapped picture 5 in from the page's edge,
// inside the second column (A4, 1 in margins, 0.5 in gap: it starts 4.38 in from the edge)
async function secondColumnPictureDocx(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(
    await readFile(resolve(repoRoot, 'fixtures/docs', '07-images-floating.docx')),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  const picture = anchored(0, 'rId7', 4572000, 101)
    .replace('<wp:wrapNone/>', '<wp:wrapSquare wrapText="bothSides"/>')
    .replace('<wp:positionH relativeFrom="column">', '<wp:positionH relativeFrom="page">')
  const text = `<w:r><w:t>${'The text beside the picture wraps round it. '.repeat(6)}</w:t></w:r>`
  const body =
    `<w:p>${text}<w:r><w:br w:type="column"/></w:r></w:p>` + `<w:p>${picture}${text}</w:p>`
  zip.file(
    'word/document.xml',
    xml
      .replace(/<w:body>[\s\S]*?(?=<w:sectPr>)/, `<w:body>${body}`)
      .replace('<w:docGrid', '<w:cols w:num="2" w:space="720"/><w:docGrid'),
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

// the picture's left edge from the page's, in document pixels
const fromPage = (img: Locator) =>
  img.evaluate((el) => {
    const paper = el.closest('.page-wrap')?.getBoundingClientRect()
    if (!paper) return Infinity
    return ((el.getBoundingClientRect().left - paper.left) * (11906 / 15)) / paper.width
  })

test('Docs a page-relative run picture in the second text column is drawn from the page edge, and a drag saves its page offset', async ({
  page,
}, testInfo) => {
  const root = await open(page, 'Columns.docx', await secondColumnPictureDocx())
  const picture = root.locator('.tiptap img.doc-inline-img')
  // its paragraph is laid out in the second column, 421 px from the page's edge
  await expect
    .poll(() =>
      picture.evaluate((el) => {
        const paper = el.closest('.page-wrap')!.getBoundingClientRect()
        const para = el.closest('p')!.getBoundingClientRect()
        return ((para.left - paper.left) * (11906 / 15)) / paper.width
      }),
    )
    .toBeGreaterThan(400)
  // 4572000 EMU = 480 px from the page's edge, not one column further right
  await expect.poll(async () => Math.abs((await fromPage(picture)) - 480)).toBeLessThan(1)
  const at = await centre(picture)
  await page.mouse.click(at.x, at.y)
  await expectSelected(picture)
  const scale = await picture.evaluate(
    (el) => el.closest('.page-wrap')!.getBoundingClientRect().width / (11906 / 15),
  )
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x - 30 * scale, at.y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await fromPage(picture)) - 450)).toBeLessThan(1)
  const { bytes } = await saveDownload(page, testInfo, 'Columns saved.docx', 'docx')
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  const offset = /<wp:positionH relativeFrom="page"><wp:posOffset>(-?\d+)</.exec(xml)?.[1]
  expect(Math.abs(Number(offset) - 450 * 9525)).toBeLessThan(1000)
  await dropFile(page, 'Columns saved.docx', bytes, DOCX)
  const again = (await editor(page, 'docs')).locator('.tiptap img.doc-inline-img')
  await again.scrollIntoViewIfNeeded()
  await expect.poll(async () => Math.abs((await fromPage(again)) - 450)).toBeLessThan(1)
})

// a picture alone in a paragraph indented 1 in, in line with text, and one alone in its
// paragraph, square-wrapped, 2 in from the page's edge
async function pictureBlocksDocx(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(
    await readFile(resolve(repoRoot, 'fixtures/docs', '07-images-floating.docx')),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  const inLine = anchored(0, 'rId7', 0, 101)
    .replace(/<wp:anchor[^>]*>/, '<wp:inline>')
    .replace('</wp:anchor>', '</wp:inline>')
    .replace(/<wp:simplePos[\s\S]*?(?=<wp:extent)/, '')
    .replace('<wp:wrapNone/>', '')
  const fromEdge = anchored(0, 'rId7', 1828800, 102)
    .replace('<wp:wrapNone/>', '<wp:wrapSquare wrapText="bothSides"/>')
    .replace('<wp:positionH relativeFrom="column">', '<wp:positionH relativeFrom="page">')
  const text = `<w:p><w:r><w:t>${'The text round the picture. '.repeat(20)}</w:t></w:r></w:p>`
  const body =
    `<w:p><w:pPr><w:ind w:left="1440"/></w:pPr>${inLine}</w:p>${text}` +
    `<w:p>${fromEdge}</w:p>${text}`
  zip.file('word/document.xml', xml.replace(/<w:body>[\s\S]*?(?=<w:sectPr>)/, `<w:body>${body}`))
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('Docs a picture block dragged out of an indented paragraph lands where it is dropped, and saves and reopens there', async ({
  page,
}, testInfo) => {
  const root = await open(page, 'Blocks.docx', await pictureBlocksDocx())
  const pictures = root.locator('.tiptap img.doc-protected-img')
  await expect(pictures).toHaveCount(2)
  const near = (img: Locator, x: number) =>
    expect.poll(async () => Math.abs((await fromPage(img)) - x)).toBeLessThan(1.5)
  await near(pictures.nth(0), 192)
  await near(pictures.nth(1), 192)
  const at = await centre(pictures.nth(0))
  await page.mouse.click(at.x, at.y)
  await expectSelected(pictures.nth(0))
  const scale = await pictures
    .nth(0)
    .evaluate((el) => el.closest('.page-wrap')!.getBoundingClientRect().width / (11906 / 15))
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 40 * scale, at.y, { steps: 5 })
  await page.mouse.up()
  await near(pictures.nth(0), 232)
  const { bytes } = await saveDownload(page, testInfo, 'Blocks saved.docx', 'docx')
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  // from the column, 96 px from the page's edge
  const offset = /<wp:positionH relativeFrom="column"><wp:posOffset>(-?\d+)</.exec(xml)?.[1]
  expect(Math.abs(Number(offset) - 136 * 9525)).toBeLessThan(15000)
  await dropFile(page, 'Blocks saved.docx', bytes, DOCX)
  const again = (await editor(page, 'docs')).locator('.tiptap img.doc-protected-img')
  await expect(again).toHaveCount(2)
  await near(again.nth(0), 232)
  await near(again.nth(1), 192)
})

test('Docs a floating picture in a text box drags and aligns in its own editor, and saves and reopens there', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    'Sub floats.docx',
    Buffer.from(await subEditorPicturesDocx(true, false)),
    DOCX,
  )
  const root = await editor(page, 'docs')
  const box = root.locator('.editor-scroll .doc-textbox').first()
  await box.dblclick()
  const boxed = box.locator('img.doc-inline-img')
  await expect(boxed).toBeVisible()
  // the picture's left and right edges from its paragraph's, in document pixels (none while
  // the text box's editor redraws it, so a poll asks again)
  const inset = (img: Locator) =>
    img.evaluate((el) => {
      const paper = el.closest('.page-wrap')?.getBoundingClientRect()
      const para = el.closest('.doc-textbox-para')?.getBoundingClientRect()
      if (!paper || !para) return { left: Infinity, right: Infinity }
      const scale = paper.width / (11906 / 15)
      const r = el.getBoundingClientRect()
      return { left: (r.left - para.left) / scale, right: (para.right - r.right) / scale }
    })
  const scale = await boxed.evaluate(
    (el) => el.closest('.page-wrap')!.getBoundingClientRect().width / (11906 / 15),
  )
  const at = await centre(boxed)
  await page.mouse.click(at.x, at.y)
  await expectSelected(boxed)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 40 * scale, at.y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await inset(boxed)).left - 40)).toBeLessThan(1)

  const right = root
    .getByTestId('docs-picture-format')
    .locator('[data-command="picture.align-right"]')
  await right.click()
  await expect.poll(async () => Math.abs((await inset(boxed)).right)).toBeLessThan(1)
  await expect(right).toHaveAttribute('aria-pressed', 'true')
  const boxedAt = await fromPage(boxed)

  const { bytes } = await saveDownload(page, testInfo, 'Sub floats.docx', 'docx')
  await dropFile(page, 'Sub floats saved.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  const again = reopened.locator('.editor-scroll .doc-textbox img').first()
  await again.scrollIntoViewIfNeeded()
  await expect.poll(async () => Math.abs((await fromPage(again)) - boxedAt)).toBeLessThan(1.5)
})

test('Docs a floating picture in a header and in a footer drags, nudges and aligns in its own editor, and saves and reopens there', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Strip floats.docx', Buffer.from(await subEditorPicturesDocx(true)), DOCX)
  const root = await editor(page, 'docs')
  const strip = (kind: string) => root.locator(`.page-wrap .page-hf-${kind}`).first()
  const near = (img: Locator, x: number) =>
    expect.poll(async () => Math.abs((await fromPage(img)) - x)).toBeLessThan(1.5)
  const placed: Record<string, number> = {}
  for (const kind of ['header', 'footer']) {
    // drawn at its column's start (1 in from the page's edge) while the editor is closed
    const shown = strip(kind).locator('img').first()
    await shown.scrollIntoViewIfNeeded()
    await near(shown, 96)
    await strip(kind).dblclick()
    const picture = strip(kind).locator('.page-hf-editor img.doc-inline-img')
    await expect(picture).toBeVisible()
    await near(picture, 96)
    const scale = await picture.evaluate(
      (el) => el.closest('.page-wrap')!.getBoundingClientRect().width / (11906 / 15),
    )
    const at = await centre(picture)
    await page.mouse.click(at.x, at.y)
    await expectSelected(picture)
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + 40 * scale, at.y, { steps: 5 })
    await page.mouse.up()
    await near(picture, 136)
    // an arrow key: 0.1 inch
    await page.keyboard.press('ArrowRight')
    await near(picture, 145.6)
    // Align Right: the 100 px picture ends at the column's right, 1 in from the page's edge
    const right = root
      .getByTestId('docs-picture-format')
      .locator('[data-command="picture.align-right"]')
    await right.click()
    await near(picture, 11906 / 15 - 96 - 100)
    await expect(right).toHaveAttribute('aria-pressed', 'true')
    placed[kind] = await fromPage(picture)
    await page.keyboard.press('Escape')
    await expect(root.locator('.page-hf-editor')).toHaveCount(0)
    await near(shown, placed[kind]!)
  }

  const { bytes } = await saveDownload(page, testInfo, 'Strip floats.docx', 'docx')
  const zip = await JSZip.loadAsync(bytes)
  for (const part of ['header1', 'footer1']) {
    const xml = await zip.file(`word/${part}.xml`)!.async('string')
    expect(xml.match(/<wp:anchor\b/g)).toHaveLength(1)
  }
  await dropFile(page, 'Strip floats saved.docx', bytes, DOCX)
  const reopened = await editor(page, 'docs')
  for (const kind of ['header', 'footer']) {
    const again = reopened.locator(`.page-wrap .page-hf-${kind}`).first().locator('img').first()
    await again.scrollIntoViewIfNeeded()
    await near(again, placed[kind]!)
  }
})
