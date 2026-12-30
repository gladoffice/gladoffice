// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { fallbackFileApis, saveDownload } from './helpers'
import { openPdf } from './pdf-helpers'

import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { loadPkcs12, countSignatures, verifySignatures } from '../../apps/pdf/src/engine/sign'
import { certificatePem } from '../../apps/pdf/tests/engine/helpers/certificate-pem'

// The ribbon shows every group at this width; narrower, groups fold into menus.
test.use({ viewport: { width: 1920, height: 1080 } })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf digital signatures survive save and validate against a trusted certificate', async ({
  page,
}, info) => {
  const frame = await openPdf(page)
  await expect(frame.getByTestId('page-0')).toBeVisible()
  await frame.getByTestId('home-zoom').click()
  await frame.getByTestId('zoom-fit-page').click()
  await frame.getByTestId('tab-protect').click()
  const box = (await frame.getByTestId('page-0').boundingBox())!
  const s = box.width / 595
  const tx = (x: number) => box.x + x * s
  const ty = (y: number) => box.y + (842 - y) * s

  // Create a self-signed digital ID (the .p12 is offered as a download).
  await frame.getByTestId('protect-create-id').click()
  await frame.getByTestId('create-id-name').fill('E2E Signer')
  await frame.getByTestId('create-id-password').fill('pw')
  await frame.getByTestId('create-id-confirm').fill('pw')
  const p12 = page.waitForEvent('download')
  await frame.getByTestId('create-id-submit').click()
  const idDownload = await p12
  expect(idDownload.suggestedFilename()).toBe('E2E_Signer.p12')
  const id = await loadPkcs12(new Uint8Array(readFileSync(await idDownload.path())), 'pw')

  // Sign invisibly: Sign tool + click on the page.
  await frame.getByTestId('protect-sign').click()
  await page.mouse.click(tx(300), ty(400))
  await expect(frame.getByTestId('sign-dialog')).toBeVisible()
  await expect(frame.getByTestId('sign-id-label')).toContainText('E2E Signer')
  await frame.getByTestId('sign-reason').fill('Approved')
  await frame.getByTestId('sign-submit').click()
  await expect(frame.getByTestId('status-signed')).toBeVisible()
  await expect(frame.getByTestId('signature-0')).toHaveAttribute('data-status', 'untrusted')
  await expect(frame.getByTestId('signature-0')).toContainText('E2E Signer')
  await frame.getByTestId('protect-trust').click()
  const trustFile = page.waitForEvent('filechooser')
  await frame.getByRole('button', { name: 'Choose certificates…' }).click()
  await (
    await trustFile
  ).setFiles({
    name: 'test-signer.pem',
    mimeType: 'application/x-pem-file',
    buffer: Buffer.from(certificatePem(id)),
  })
  await expect(frame.getByTestId('trust-dialog')).toContainText('SHA-256:')
  await frame.getByRole('button', { name: 'Trust selected certificates' }).click()
  await frame
    .getByTestId('trust-dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .last()
    .click()
  await expect(frame.getByTestId('signature-0')).toHaveAttribute('data-status', 'valid')

  // Save and check the file independently.
  const { bytes: saved } = await saveDownload(page, info, 'saved.pdf')
  const doc = await PdfDocument.open(saved)
  expect(extractPageText(doc, 0)).toContain('Sample')
  expect(countSignatures(doc)).toBe(1)
  const [report] = verifySignatures(doc, saved)
  expect(report).toMatchObject({
    intact: true,
    coversWholeDocument: true,
    signer: 'E2E Signer',
    reason: 'Approved',
  })
  doc.dispose()
})
