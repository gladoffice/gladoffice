// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields } from '@/engine/pdfium/forms';
import { addSignatureField, createSelfSignedId, signDocument } from '@/engine/sign';
import { writeSignaturePlaceholder } from '@/engine/sign/placeholder';
import { captureSignatureField, placeVisualSignature } from '@/engine/pdfium/visual-signatures';
import { completedSignatureFields } from '@/app/forms/signature-completion';
import { logicalFieldKey } from '@/app/forms/field-navigation';
import { makeFixture } from './helpers/fixtures';
const rect = { left: 100, bottom: 100, right: 200, top: 130 };

it('visual marks and unsigned digital placeholders never complete a signature field', async () => {
  const source = await makeFixture('blank');
  const bytes = await addSignatureField(source, 0, rect, 'Approval');
  const visual = await PdfDocument.open(bytes);
  placeVisualSignature(
    visual,
    captureSignatureField(visual, 0, 0)!,
    { width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) },
    'visual',
  );
  expect((await completedSignatureFields(visual, visual.save())).size).toBe(0);
  const placeholder = (
    await writeSignaturePlaceholder(source, { pageIndex: 0, rect, fieldName: 'Placeholder' })
  ).bytes;
  const doc = await PdfDocument.open(placeholder);
  expect((await completedSignatureFields(doc, placeholder)).size).toBe(0);
  visual.dispose();
  doc.dispose();
});

it('only the cryptographically verified field completes, including certificate validity', async () => {
  const { id } = await createSelfSignedId({ name: 'Form Test', password: 'test', days: 30 });
  const source = await addSignatureField(await makeFixture('blank'), 0, rect, 'StillEmpty');
  const bytes = await signDocument(source, {
    id,
    pageIndex: 0,
    rect: { ...rect, bottom: 200, top: 230 },
    fieldName: 'Signed',
  });
  const doc = await PdfDocument.open(bytes);
  const fields = allFields(doc);
  expect(await completedSignatureFields(doc, bytes)).toEqual(
    new Set([logicalFieldKey(fields.find(({ field }) => field.name === 'Signed')!)]),
  );
  const corrupted = bytes.slice();
  corrupted[10] ^= 1;
  expect((await completedSignatureFields(doc, corrupted)).size).toBe(0);
  doc.dispose();
});

it('a dictionary borrowing another signature ByteRange without its Contents is not signed', async () => {
  const { id } = await createSelfSignedId({ name: 'Form Test', password: 'test', days: 30 });
  const bytes = await signDocument(await makeFixture('blank'), {
    id,
    pageIndex: 0,
    rect,
    fieldName: 'Signed',
  });
  const doc = await PdfDocument.open(bytes);
  const canonical = new TextDecoder('latin1').decode(doc.save());
  const range = /\/ByteRange\s*(\[[^\]]*\])/.exec(canonical)![1];
  const { RawPdf } = await import('@/engine/text/pdfdoc/raw');
  const { appendRevision, plainObject } = await import('@/engine/text/pdfdoc/revision');
  const withEmpty = await addSignatureField(bytes, 0, { ...rect, bottom: 200, top: 230 }, 'Forged');
  const emptyDoc = await PdfDocument.open(withEmpty);
  const target = captureSignatureField(emptyDoc, 0, 1)!;
  const pdf = (await RawPdf.parse(withEmpty))!;
  const forged = appendRevision(pdf, [
    {
      num: target.objectNumber,
      body: plainObject(
        pdf
          .objectBody(target.objectNumber)!
          .replace(/>>\s*$/, ` /V << /Type /Sig /ByteRange ${range} >> >>`),
      ),
    },
  ])!;
  const reopened = await PdfDocument.open(forged);
  const completed = await completedSignatureFields(reopened, forged);
  expect(
    completed.has(
      logicalFieldKey(allFields(reopened).find(({ field }) => field.name === 'Forged')!),
    ),
  ).toBe(false);
  doc.dispose();
  emptyDoc.dispose();
  reopened.dispose();
});
