// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { editor, repoRoot } from './helpers'
import { resolve } from 'node:path'
import {
  clickReachable,
  expectChromeRegion,
  expectMobileShell,
  expectReachable,
  startMobile,
} from './mobile-reachability-helpers'
import { dismissPhoneDialog, inspectPhoneDialog } from './narrow-dialog-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, actionTimeout: 30_000 })

for (const kind of ['Design', 'Web'] as const) {
  test(`${kind} phone resize export and print remain operable`, async ({ page }, info) => {
    await startMobile(page, 'en')
    await clickReachable(page.locator(`.create-card.${kind.toLowerCase()}`))
    const frame = await editor(page, 'design')
    // a website or app has no Resize (docs/spec/editors/presentation.md, Resize by kind)
    if (kind === 'Design') {
      await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
      await clickReachable(frame.getByRole('menuitem', { name: 'Resize design', exact: true }))
      const resize = frame.getByRole('dialog', { name: 'Resize design' })
      await inspectPhoneDialog(resize)
      await clickReachable(resize.getByRole('button', { name: 'Create resized copies' }))
      await inspectPhoneDialog(resize)
      await clickReachable(resize.getByRole('button', { name: 'Resize this design' }))
      await resize.getByLabel('W px', { exact: true }).fill('600')
      await resize.getByLabel('W px', { exact: true }).press('Enter')
      await resize.getByLabel('H px', { exact: true }).fill('400')
      await resize.getByLabel('H px', { exact: true }).press('Enter')
      await clickReachable(resize.getByRole('button', { name: 'Resize', exact: true }))
    }
    await clickReachable(frame.getByRole('button', { name: 'Export', exact: true }).first())
    const output = frame.getByRole('dialog', { name: 'Export', exact: true })
    for (const format of ['PNG', 'JPG', 'PDF', 'SVG', 'Project file', 'HTML']) {
      await clickReachable(output.getByTitle(`Export as ${format}`, { exact: true }))
      await inspectPhoneDialog(output)
    }
    // a design exports one HTML file by default, a website a zip folder (docs/spec/editors/design.md, HTML export formats)
    const next = page.waitForEvent('download')
    await clickReachable(output.getByRole('button', { name: 'Export', exact: true }))
    const download = await next
    const path = info.outputPath(download.suggestedFilename())
    await download.saveAs(path)
    const bytes = new Uint8Array(await readFile(path))
    const page1 = path.endsWith('.zip') ? unzipSync(bytes)['index.html']! : bytes
    expect(strFromU8(page1)).toContain('<html')
    await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
    await clickReachable(frame.getByRole('menuitem', { name: /^Print/ }))
    const print = frame.getByRole('dialog', { name: 'Print', exact: true })
    await inspectPhoneDialog(print)
    await clickReachable(print.getByRole('button', { name: 'Custom', exact: true }))
    await print.getByLabel('Page range').fill('1')
    await inspectPhoneDialog(print)
    await dismissPhoneDialog(print, 'Close')
    await expectMobileShell(page, frame)
  })

  test(`${kind} phone templates and command dialogs remain operable`, async ({ page }) => {
    await startMobile(page, 'en', { 'gladoffice.ui.theme': 'dark' })
    await clickReachable(page.locator(`.create-card.${kind.toLowerCase()}`))
    const frame = await editor(page, 'design')
    // the bottom tab's Templates opens the template library over the editor
    const templatesTab = frame.locator('[data-command="panel.tab.templates"]:visible').first()
    await clickReachable(templatesTab)
    const library = frame.locator('[data-template-library]')
    await expectChromeRegion(library)
    await expectReachable(library.locator('[data-gallery-search]'))
    const chips = library.locator('[data-category-chips] .category-chip')
    if (kind === 'Design') {
      await clickReachable(chips.filter({ hasText: /^Poster/ }))
      await clickReachable(library.locator('[data-filter-button="size"]'))
      await clickReachable(library.locator('[data-filter-panel="size"] [data-size="all"]'))
    } else {
      await clickReachable(chips.filter({ hasText: /^Mobile App/ }))
      await clickReachable(chips.filter({ hasText: /^Website/ }))
    }
    const card = library.getByTestId('template-card').first()
    await clickReachable(card)
    // an empty document takes the template whole
    const use = library.locator('[data-template-choice="use"]')
    await expect(use).toBeEnabled({ timeout: 30_000 })
    await clickReachable(use)
    const content = frame.locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-type]')
    await expect.poll(() => content.count()).toBeGreaterThan(0)
    await expect(library).toBeHidden()
    // with content, the preview offers the choices, each reachable
    await clickReachable(templatesTab)
    await clickReachable(card)
    const preview = library.locator('.template-preview')
    await expect(library.locator('[data-template-choice="design"]')).toBeEnabled({
      timeout: 30_000,
    })
    await inspectPhoneDialog(preview)
    await dismissPhoneDialog(preview, 'Close')
    await clickReachable(library.locator('[data-command="library.Close"]'))
    await expect(library).toBeHidden()
    // the Keyboard shortcuts list by its key (a phone's status bar has no room for its button);
    // a website has no Bulk create (bulk-create-alignment.spec.ts)
    await frame.locator('body').press('?')
    const shortcuts = frame.getByRole('dialog')
    await inspectPhoneDialog(shortcuts)
    await dismissPhoneDialog(shortcuts, 'Close')
    if (kind === 'Design') {
      await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
      await clickReachable(frame.getByRole('menuitem', { name: /^Bulk create/ }))
      const bulk = frame.getByRole('dialog')
      await inspectPhoneDialog(bulk)
      await dismissPhoneDialog(bulk, 'Close')
    }
    // the command search (docs/spec/command-search.md), which Ctrl/⌘K opens too
    await clickReachable(frame.locator('[data-command="quick.search"]'))
    const commands = frame.locator('.gladoffice-command-search')
    await frame
      .locator('.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field')
      .fill('PhoneUnmatchedCommand')
    await inspectPhoneDialog(commands)
    await page.keyboard.press('Escape')
    await expect(commands).toHaveCount(0)
    await expectMobileShell(page, frame)
  })
}

test('Design phone image cutout and bulk creation edit real content', async ({ page }) => {
  await startMobile(page, 'en')
  await clickReachable(page.locator('.create-card.design'))
  const frame = await editor(page, 'design')
  const canvas = '[data-artboard-page]:not([data-page-thumb] *)'
  await clickReachable(frame.getByRole('button', { name: 'Uploads', exact: true }).first())
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads
    .locator('[data-uploads-input]')
    .setInputFiles(resolve(repoRoot, 'apps/web/public/icon-192.png'))
  await clickReachable(uploads.locator('[role="button"][draggable="true"]').first())
  const picture = frame.locator(`${canvas} [data-el-type="image"] img`)
  const before = await picture.getAttribute('src')
  await clickReachable(frame.locator('[data-remove-background-open]'))
  const cutout = frame.getByRole('dialog', { name: 'Remove background', exact: true })
  await clickReachable(cutout.locator('[data-cutout-method="colour"]'))
  await expect(cutout.locator('[data-cutout-apply]')).toBeEnabled()
  await inspectPhoneDialog(cutout)
  await cutout.locator('[data-cutout-tolerance]').fill('20')
  await clickReachable(cutout.locator('[data-cutout-apply]'))
  await expect(picture).not.toHaveAttribute('src', before!)
  await expect(picture).toHaveAttribute('src', /^data:image\/png/)
  await clickReachable(frame.getByRole('button', { name: 'Text', exact: true }).first())
  await clickReachable(frame.getByRole('button', { name: 'Add a heading', exact: true }).first())
  await frame.locator('[contenteditable="true"]').fill('{{Name}}')
  await page.keyboard.press('Escape')
  await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(frame.getByRole('menuitem', { name: /^Bulk create/ }))
  const bulk = frame.getByRole('dialog', { name: 'Bulk create', exact: true })
  await inspectPhoneDialog(bulk)
  const chooser = page.waitForEvent('filechooser')
  await clickReachable(bulk.getByRole('button', { name: 'Load CSV…', exact: true }))
  await (
    await chooser
  ).setFiles({
    name: 'phone.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name\nPhone Alice\nPhone Bob\n'),
  })
  await inspectPhoneDialog(bulk)
  await clickReachable(bulk.getByRole('button', { name: 'Create 2 pages', exact: true }))
  await expect(bulk).toBeHidden()
  await expect(frame.locator(`${canvas} [data-el-type="text"]`)).toContainText('Phone Alice')
  await expectMobileShell(page, frame)
})
