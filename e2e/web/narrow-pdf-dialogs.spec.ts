// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { closeActive, dropFile, editor, openFile, saveDownload } from './helpers'
import { clickReachable, expectChromeRegion, startMobile } from './mobile-reachability-helpers'
import { dismissPhoneDialog, inspectPhoneDialog } from './narrow-dialog-helpers'
import { independentlyReadPdfText } from './pdf-helpers'
import { writeImagePdf } from './pdf-acceptance-helpers'
import { en } from '../../apps/pdf/src/locales/en'
import { xfaFixture } from '../../apps/pdf/tests/engine/helpers/xfa'

// reachability is checked by state (expectReachable); a click or a save on a slow CPU may take longer
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, actionTimeout: 30_000 })

async function openPdf(page: Page) {
  await startMobile(page, 'en')
  const pdf = await PDFDocument.create()
  for (let i = 1; i <= 2; i++)
    pdf.addPage([400, 600]).drawText(`Phone PDF page ${i}`, { x: 30, y: 500, size: 16 })
  const bytes = Buffer.from(await pdf.save())
  await dropFile(page, `Phone-${'long-filename-'.repeat(8)}.pdf`, bytes, 'application/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  return { frame, bytes }
}

async function tab(frame: FrameLocator, name: string) {
  const control = frame.getByTestId(`tab-${name}`)
  // a narrow strip moves the tabs that do not fit into its "…" menu
  if (!(await control.isVisible())) {
    await clickReachable(frame.getByTestId('tab-more'))
    await clickReachable(frame.getByTestId(`tab-more-${name}`))
  }
  if ((await control.getAttribute('aria-selected')) !== 'true') await clickReachable(control)
  if (await frame.locator('#pdf-ribbon-panel').isHidden())
    await clickReachable(frame.locator('.pdf-ribbon-toggle'))
}

async function command(frame: FrameLocator, name: string) {
  const control = frame.locator('#pdf-ribbon-panel').getByRole('button', { name, exact: true })
  // a command of a group collapsed for lack of room is in that group's menu
  const menus = frame.locator('#pdf-ribbon-panel [data-testid^="group-menu-"]')
  for (let i = 0; !(await control.isVisible()) && i < (await menus.count()); i++) {
    await menus.nth(i).click()
    if (!(await control.isVisible())) await frame.locator('body').press('Escape')
  }
  await clickReachable(control)
}

test('PDF phone dialogs keep page tools and export settings reachable', async ({ page }) => {
  const { frame } = await openPdf(page)
  for (const name of [
    'insert',
    'delete',
    'extract',
    'replace',
    'crop',
    'split',
    'pageSize',
    'nup',
    'splitGrid',
    'compress',
  ] as const) {
    await test.step(name, async () => {
      await tab(frame, 'pages')
      await command(frame, en[`ribbon.layout.${name}`])
      const dialog = frame.getByRole('dialog')
      await inspectPhoneDialog(dialog)
      await dismissPhoneDialog(dialog)
      await expect(frame.getByTestId('page-count')).toContainText('2')
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
    })
  }
  await tab(frame, 'convert')
  for (const id of ['convert-to-images', 'convert-ocr', 'convert-extract-text']) {
    await clickReachable(frame.getByTestId(id))
    const dialog = frame.getByRole('dialog')
    await inspectPhoneDialog(dialog)
    if (id === 'convert-extract-text') {
      await clickReachable(dialog.getByTestId('extract-text-submit'))
      await expect(dialog.getByTestId('extract-text-output')).toHaveValue(/Phone PDF page/)
      await inspectPhoneDialog(dialog)
      await clickReachable(dialog.getByRole('button', { name: 'Close', exact: true }).last())
    } else await dismissPhoneDialog(dialog)
  }
  for (const name of [en['file.print'], en['file.properties'], en['file.cjkRegion']]) {
    await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
    await clickReachable(frame.getByRole('menuitem', { name, exact: false }))
    const dialog = frame.getByRole('dialog')
    await inspectPhoneDialog(dialog)
    if (name === en['file.cjkRegion']) await dismissPhoneDialog(dialog, 'Close')
    else await dismissPhoneDialog(dialog)
  }
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('PDF phone decoration dialogs apply and undo changes', async ({ page }, info) => {
  const { frame } = await openPdf(page)
  await tab(frame, 'pages')
  for (const name of ['pageNumbers', 'watermark', 'background'] as const) {
    await command(frame, en[`ribbon.layout.${name}`])
    const dialog = frame.getByRole('dialog')
    await inspectPhoneDialog(dialog)
    if (name === 'watermark') {
      await dialog.getByRole('radio', { name: en['dialogs.watermark.image'], exact: true }).check()
      await inspectPhoneDialog(dialog)
    }
    await dismissPhoneDialog(dialog)
  }
  await clickReachable(frame.getByTestId('layout-bates'))
  let dialog = frame.getByRole('dialog')
  await dialog.getByLabel('Prefix', { exact: true }).fill('PHONE-')
  await expect(dialog.getByTestId('bates-preview')).toContainText('PHONE-000001')
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(dialog)
  await command(frame, en['ribbon.layout.headerFooter'])
  // by its name: while Apply works, the progress is a dialog over this one
  dialog = frame.getByRole('dialog', { name: en['dialogs.headerFooter.title'], exact: true })
  await inspectPhoneDialog(dialog)
  await dialog
    .getByRole('textbox', { name: en['dialogs.headerFooter.headerLeft'], exact: true })
    .fill('PHONE HEADER')
  await clickReachable(dialog.getByRole('button', { name: 'Apply', exact: true }))
  await expect(dialog).toBeHidden()
  const saved = await saveDownload(page, info, 'phone-decorations.pdf')
  expect(await independentlyReadPdfText(saved.bytes)).toContain('PHONE HEADER')
  await frame.getByTestId('page-stage').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  const undone = await saveDownload(page, info, 'phone-decorations-undone.pdf')
  expect(await independentlyReadPdfText(undone.bytes)).not.toContain('PHONE HEADER')
})

test('PDF phone security and signature dialogs remain operable', async ({ page }) => {
  const { frame } = await openPdf(page)
  await tab(frame, 'protect')
  for (const id of ['protect-password', 'protect-certify', 'protect-create-id', 'protect-trust']) {
    await clickReachable(frame.getByTestId(id))
    const dialog = frame.getByRole('dialog')
    await inspectPhoneDialog(dialog)
    if (id === 'protect-trust') {
      await clickReachable(dialog.getByRole('button', { name: 'Close', exact: true }).last())
    } else await dismissPhoneDialog(dialog)
  }
  await tab(frame, 'home')
  await clickReachable(frame.getByTestId('home-quicksign'))
  const signature = frame.getByTestId('quicksign-dialog')
  await inspectPhoneDialog(signature)
  for (const mode of ['draw', 'type', 'image']) {
    await clickReachable(signature.getByTestId(`quicksign-tab-${mode}`))
    if (mode === 'type') {
      await signature.getByTestId('quicksign-typed').fill('AlexandriaLongSignatureName')
      await expect(signature.getByTestId('quicksign-place')).toBeEnabled()
    }
    await inspectPhoneDialog(signature)
  }
  await dismissPhoneDialog(signature)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('PDF phone signing keeps a long loaded identity and its actions inside the dialog', async ({
  page,
}) => {
  const { frame } = await openPdf(page)
  await tab(frame, 'protect')
  await clickReachable(frame.getByTestId('protect-create-id'))
  const name = 'AlexandriaLongSignatureNameForPhoneLayout'
  await frame.getByTestId('create-id-name').fill(name)
  await frame.getByTestId('create-id-password').fill('phone-password')
  await frame.getByTestId('create-id-confirm').fill('phone-password')
  await inspectPhoneDialog(frame.getByTestId('create-id-dialog'))
  const download = page.waitForEvent('download')
  await clickReachable(frame.getByTestId('create-id-submit'))
  await download
  await expect(frame.getByTestId('create-id-dialog')).toBeHidden()
  await clickReachable(frame.getByTestId('protect-certify'))
  const dialog = frame.getByTestId('sign-dialog')
  await expect(dialog.getByTestId('sign-id-label')).toContainText(name)
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.getByRole('button', { name: 'Change', exact: true }))
  await expect(dialog.getByTestId('sign-id-label')).toHaveCount(0)
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(dialog)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('PDF phone creation comparison and measurement dialogs cancel cleanly', async ({ page }) => {
  const { frame, bytes } = await openPdf(page)
  await tab(frame, 'home')
  await clickReachable(frame.getByTestId('home-combine'))
  let dialog = frame.getByRole('dialog')
  await expect(dialog.getByTestId('add-files-row')).toHaveCount(1)
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(dialog)
  await tab(frame, 'pages')
  await clickReachable(frame.getByTestId('convert-batch'))
  dialog = frame.getByRole('dialog')
  const chooser = page.waitForEvent('filechooser')
  await clickReachable(dialog.getByTestId('batch-choose'))
  await (
    await chooser
  ).setFiles({
    name: `Batch-${'filename'.repeat(12)}.pdf`,
    mimeType: 'application/pdf',
    buffer: bytes,
  })
  await dialog.getByTestId('batch-bates').check()
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.getByRole('button', { name: 'Close', exact: true }).last())
  await tab(frame, 'review')
  await clickReachable(frame.getByTestId('review-compare'))
  dialog = frame.getByRole('dialog')
  const compareChooser = page.waitForEvent('filechooser')
  await clickReachable(dialog.getByRole('button', { name: 'Choose the second PDF…', exact: true }))
  await (
    await compareChooser
  ).setFiles({
    name: `Comparison-${'filename'.repeat(12)}.pdf`,
    mimeType: 'application/pdf',
    buffer: bytes,
  })
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.getByTestId('compare-run'))
  await expect(dialog).toContainText('0 of 2 pages differ')
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.getByRole('button', { name: 'Close', exact: true }).last())
  await clickReachable(frame.getByTestId('review-measure'))
  dialog = frame.getByRole('dialog')
  await expect(dialog.getByTestId('measure-canvas')).toBeVisible()
  await inspectPhoneDialog(dialog)
  const preview = dialog.getByTestId('measure-canvas').locator('../..')
  await preview.scrollIntoViewIfNeeded()
  await expectChromeRegion(preview)
  const box = (await preview.boundingBox())!
  await page.mouse.click(box.x + 30, box.y + 30)
  await page.mouse.click(box.x + 100, box.y + 80)
  await expect(dialog.getByTestId('measure-result')).toHaveText(/\d.*mm/)
  await expect(
    dialog.getByRole('button', { name: en['measure.undoPoint'], exact: true }),
  ).toBeEnabled()
  await clickReachable(dialog.getByRole('button', { name: 'Close', exact: true }).last())
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('PDF phone password prompts unlock and remove protection', async ({ page }, info) => {
  test.slow()
  const { frame } = await openPdf(page)
  await tab(frame, 'protect')
  await clickReachable(frame.getByTestId('protect-password'))
  await frame.getByTestId('protect-user').fill('reader-password')
  await frame.getByTestId('protect-user-confirm').fill('reader-password')
  await frame.getByTestId('protect-owner').fill('owner-password')
  await inspectPhoneDialog(frame.getByRole('dialog'))
  await clickReachable(frame.getByTestId('protect-submit'))
  await expect(frame.getByTestId('protect-dialog')).toBeHidden()
  const saved = await saveDownload(page, info, 'phone-protected.pdf')
  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'pdf')
  const password = reopened.getByTestId('password-dialog')
  await inspectPhoneDialog(password)
  await password.getByTestId('password-input').fill('wrong')
  await clickReachable(password.getByTestId('password-submit'))
  // the refused password opens the dialog anew, with an empty field
  await expect(password).toContainText(en['dialogs.password.wrong'])
  await expect(reopened.getByTestId('page-0')).toHaveCount(0)
  await inspectPhoneDialog(password)
  await password.getByTestId('password-input').fill('reader-password')
  await clickReachable(password.getByTestId('password-submit'))
  await expect(password).toBeHidden()
  await expect(reopened.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  await tab(reopened, 'protect')
  await clickReachable(reopened.getByTestId('protect-remove-security'))
  const removal = reopened.getByTestId('remove-security-dialog')
  await inspectPhoneDialog(removal)
  await removal.getByTestId('remove-security-password').fill('owner-password')
  await clickReachable(removal.getByTestId('remove-security-submit'))
  await expect(removal).toBeHidden()
  const unprotected = await saveDownload(page, info, 'phone-unprotected.pdf')
  expect(await independentlyReadPdfText(unprotected.bytes)).toContain('Phone PDF page 1')
})

test('PDF phone link and redaction dialogs cancel without changing pages', async ({ page }) => {
  const { frame } = await openPdf(page)
  await tab(frame, 'pages')
  await command(frame, en['ribbon.layout.links'])
  const canvas = frame.locator('canvas[data-page="0"]')
  await canvas.scrollIntoViewIfNeeded()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x + 110, box.y + 65, { steps: 5 })
  await page.mouse.up()
  const link = frame.getByTestId('link-dialog')
  await inspectPhoneDialog(link)
  await link.getByRole('radio', { name: en['dialogs.link.page'], exact: true }).check()
  await inspectPhoneDialog(link)
  await dismissPhoneDialog(link)
  await tab(frame, 'protect')
  await clickReachable(frame.getByTestId('protect-apply-redactions'))
  const redactions = frame.getByTestId('apply-redactions-dialog')
  await inspectPhoneDialog(redactions)
  await dismissPhoneDialog(redactions)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('PDF phone image tools keep crop cutout and opacity controls reachable', async ({
  page,
}, info) => {
  await startMobile(page, 'en')
  const bytes = await writeImagePdf(info.outputPath('phone-image.pdf'))
  await dropFile(page, 'Phone image.pdf', Buffer.from(bytes), 'application/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  await tab(frame, 'edit')
  const image = frame.locator('[data-testid^="pdf-editor-image-"]').first()
  for (const mode of ['crop', 'cutout', 'opacity']) {
    await image.click()
    await tab(frame, 'edit')
    await clickReachable(frame.getByTestId(`edit-image-${mode}`))
    const dialog = frame.getByRole('dialog')
    // the shared Remove background dialog (editors.md): its slider is By color's tolerance
    if (mode === 'cutout')
      await clickReachable(dialog.getByRole('radio', { name: 'By color', exact: true }))
    await expect(dialog.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled()
    await inspectPhoneDialog(dialog)
    if (mode === 'crop') {
      await dialog
        .getByRole('button', { name: 'Top-left crop handle', exact: true })
        .press('ArrowRight')
    } else {
      // the shared Remove background dialog starts on one click; its tolerance is the
      // By colour method's (docs/spec/editors.md)
      if (mode === 'cutout') await clickReachable(dialog.locator('[data-cutout-method="colour"]'))
      await dialog.getByRole('slider').fill('50')
    }
    await dismissPhoneDialog(dialog)
    await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  }
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('PDF phone XFA warnings preserve an edited draft on cancellation', async ({ page }) => {
  await startMobile(page, 'en')
  await dropFile(
    page,
    'Phone XFA.pdf',
    Buffer.from(xfaFixture('foreground', true)),
    'application/pdf',
  )
  const frame = await editor(page, 'pdf')
  const notice = frame.getByRole('dialog', { name: 'XFA form', exact: true })
  await inspectPhoneDialog(notice)
  await dismissPhoneDialog(notice, 'Close')
  await frame.getByTestId('fill-0-0').fill('Phone draft')
  await frame.getByTestId('fill-0-0').press('Enter')
  await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(frame.getByRole('menuitem', { name: /^Save As/ }))
  const warning = frame.getByRole('dialog', { name: 'Save this XFA form?', exact: true })
  await inspectPhoneDialog(warning)
  await dismissPhoneDialog(warning)
  await expect(frame.getByTestId('fill-0-0')).toHaveValue('Phone draft')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
})

test('PDF phone open errors can be dismissed before opening a valid document', async ({ page }) => {
  test.slow()
  await startMobile(page, 'en')
  await dropFile(page, 'Broken.pdf', Buffer.from('%PDF-1.7\nBroken PDF'), 'application/pdf')
  const frame = await editor(page, 'pdf')
  const error = frame.getByTestId('error-dialog')
  await inspectPhoneDialog(error)
  await dismissPhoneDialog(error, 'OK')
  await expect(frame.getByTestId('page-0')).toHaveCount(0)
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Recovered phone document')
  await dropFile(page, 'Valid.pdf', Buffer.from(await pdf.save()), 'application/pdf')
  const valid = await editor(page, 'pdf')
  await expect(valid.getByTestId('page-0').locator('canvas').first()).toBeVisible()
})
