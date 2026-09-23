import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { certificatePem, loadPkcs12, countSignatures, verifySignatures } from '@/engine/sign';

const sample = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'sample.pdf');

test('redacts text, signs with a new digital ID and validates', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(sample);
  await expect(page.getByTestId('page-0')).toBeVisible();
  await page.getByRole('button', { name: 'Fit page' }).click();
  await page.getByTestId('tab-protect').click();
  const box = (await page.getByTestId('page-0').boundingBox())!;
  const s = box.width / 595;
  const tx = (x: number) => box.x + x * s;
  const ty = (y: number) => box.y + (842 - y) * s;

  // Mark the heading "Sample" for redaction by dragging across it.
  await page.getByTestId('protect-redact-text').click();
  await page.mouse.move(tx(70), ty(747));
  await page.mouse.down();
  await page.mouse.move(tx(170), ty(747), { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="annot-0-"][data-subtype="28"]')).toHaveCount(1);

  // Mark an area too.
  await page.getByTestId('protect-redact-area').click();
  await page.mouse.move(tx(300), ty(650));
  await page.mouse.down();
  await page.mouse.move(tx(500), ty(600), { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="annot-0-"][data-subtype="28"]')).toHaveCount(2);

  // Apply: the marks disappear and the text is gone.
  await page.getByTestId('protect-apply-redactions').click();
  await expect(page.getByTestId('apply-redactions-dialog')).toBeVisible();
  await page.getByTestId('apply-redactions-submit').click();
  await expect(page.locator('[data-testid^="annot-0-"][data-subtype="28"]')).toHaveCount(0);

  // Create a self-signed digital ID (the .p12 is offered as a download).
  await page.getByTestId('protect-create-id').click();
  await page.getByTestId('create-id-name').fill('E2E Signer');
  await page.getByTestId('create-id-password').fill('pw');
  await page.getByTestId('create-id-confirm').fill('pw');
  const p12 = page.waitForEvent('download');
  await page.getByTestId('create-id-submit').click();
  const idDownload = await p12;
  expect(idDownload.suggestedFilename()).toBe('E2E_Signer.p12');
  const id = loadPkcs12(new Uint8Array(readFileSync(await idDownload.path())), 'pw');

  // Sign invisibly: Sign tool + click on the page.
  await page.getByTestId('protect-sign').click();
  await page.mouse.click(tx(300), ty(400));
  await expect(page.getByTestId('sign-dialog')).toBeVisible();
  await expect(page.getByTestId('sign-id-label')).toContainText('E2E Signer');
  await page.getByTestId('sign-reason').fill('Approved');
  await page.getByTestId('sign-submit').click();
  await expect(page.getByTestId('status-signed')).toBeVisible();
  await expect(page.getByTestId('signature-0')).toHaveAttribute('data-status', 'untrusted');
  await expect(page.getByTestId('signature-0')).toContainText('E2E Signer');
  await page.getByTestId('protect-trust').click();
  const trustFile = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose certificates…' }).click();
  await (await trustFile).setFiles({ name: 'test-signer.pem', mimeType: 'application/x-pem-file', buffer: Buffer.from(certificatePem(id)) });
  await expect(page.getByTestId('trust-dialog')).toContainText('SHA-256:');
  await page.getByRole('button', { name: 'Trust selected certificates' }).click();
  await page.getByTestId('trust-dialog').getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(page.getByTestId('signature-0')).toHaveAttribute('data-status', 'valid');

  // Save and check the file independently.
  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…').click();
  const saved = new Uint8Array(readFileSync(await (await download).path()));
  const doc = await PdfDocument.open(saved);
  expect(extractPageText(doc, 0)).not.toContain('Sample');
  expect(countSignatures(doc)).toBe(1);
  const [report] = verifySignatures(doc, saved);
  expect(report).toMatchObject({ intact: true, coversWholeDocument: true, signer: 'E2E Signer', reason: 'Approved' });
  doc.dispose();
});
