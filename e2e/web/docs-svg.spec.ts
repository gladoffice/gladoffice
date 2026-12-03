// SPDX-License-Identifier: Apache-2.0
// SVG pictures in Docs (docs/spec/docs-insert-ui.md, SVG pictures): an SVG asset inserted
// from Insert › Image › SVG library shows as an SVG picture, and a plain SVG icon edited in the SVG
// Vector editor through a linked tab comes back changed.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, featureSvg, featureSvgOff } from './helpers'

test.setTimeout(180_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">' +
  '<rect id="box" x="10" y="10" width="100" height="100" fill="#1030e0"/></svg>'

/** the markup an SVG data URL carries */
const svgOf = (src: string) => {
  const body = src.slice(src.indexOf(',') + 1)
  return src.includes(';base64,')
    ? Buffer.from(body, 'base64').toString('utf8')
    : decodeURIComponent(body)
}

async function newDoc(page: Page): Promise<FrameLocator> {
  await page.goto('/#/new/docs')
  const docs = await editor(page, 'docs')
  await docs.locator('.ProseMirror').first().click()
  return docs
}

test('an SVG asset inserted in Docs appears as an svg picture', async ({ page }) => {
  // the SVG library row exists only with SVG on (docs-insert-ui.md, Picture)
  test.skip(!featureSvg, featureSvgOff)
  const docs = await newDoc(page)
  await docs.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  // Insert › Image › SVG library: the shell's SVG library, to insert into this document
  // (docs/spec/docs-insert-ui.md, Picture)
  await docs.locator('[data-command="insert.Picture"]').click()
  await docs.locator('[data-command="insert.Picture.svgLibrary"]').click()
  const library = page.locator('#library-dialog')
  await expect(library).toHaveAttribute('data-library', 'svg-assets')
  await expect(page).toHaveURL(/#\/svg-assets\?insert=/)
  const tiles = library.locator('[data-svg-asset]')
  await expect(tiles.first()).toBeVisible({ timeout: 30_000 })
  await tiles.first().click()
  await expect(library).toHaveCount(0)
  const picture = docs.locator('img.doc-protected-img')
  await expect(picture).toHaveCount(1, { timeout: 30_000 })
  await expect(picture).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/)
})

test('a plain SVG icon in Docs is edited in the SVG Vector editor and the page shows the change', async ({
  page,
}) => {
  test.skip(!featureSvg, featureSvgOff)
  const docs = await newDoc(page)
  // the icon dropped on the page becomes an SVG picture
  await docs
    .locator('.ProseMirror')
    .first()
    .evaluate((element, text) => {
      const data = new DataTransfer()
      data.items.add(new File([text], 'icon.svg', { type: 'image/svg+xml' }))
      const box = element.getBoundingClientRect()
      const at = { clientX: box.x + 40, clientY: box.y + 10 }
      for (const kind of ['dragenter', 'dragover', 'drop'])
        element.dispatchEvent(
          new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data, ...at }),
        )
    }, ICON)
  const picture = docs.locator('img.doc-protected-img')
  await expect(picture).toHaveCount(1, { timeout: 30_000 })
  const shown = async () => svgOf((await picture.getAttribute('src'))!)
  expect(await shown()).toContain('#1030e0')

  await picture.click()
  await picture.click({ button: 'right' })
  await docs.getByRole('menuitem', { name: 'Edit in the SVG Vector editor' }).click()

  // a linked SVG Vector tab on the picture's own file
  const svg = await editor(page, 'svg')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('.svg')
  const chip = page.locator('.editor-panel:not([hidden]) [data-linked-chip]')
  await expect(chip).toBeVisible()

  // the rectangle's fill becomes a swatch colour, then Save
  await svg.getByRole('tab', { name: 'Layers' }).click()
  await svg.locator('.layer-row').first().click()
  await svg.getByRole('tab', { name: 'Properties' }).click()
  await svg.getByRole('button', { name: 'Edit Fill', exact: true }).first().click()
  await svg.getByRole('button', { name: 'Set color #f25585' }).first().click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#notices')).toContainText('Image updated from its editing tab')

  // back in Docs, the picture shows the change and is still an SVG picture
  await chip.click()
  await expect(page.locator('.tab[aria-selected="true"]')).not.toContainText('.svg')
  await expect.poll(shown).toContain('#f25585')
  await expect(picture).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/)
})
