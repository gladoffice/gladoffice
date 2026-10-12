// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { makeFixture } from './helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { FIELD_FLAG, readFields, updateField } from '@/engine/pdfium/forms';
import { ANNOT, deleteAnnotation, readAnnotations, updateAnnotation } from '@/engine/pdfium/annots';
import { addSignatureField, countSignatures } from '@/engine/sign';
import { writeSignaturePlaceholder } from '@/engine/sign/placeholder';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { renderPage } from '@/engine/pdfium/render';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { appendRevision, plainObject } from '@/engine/text/pdfdoc/revision';
import {
  captureSignatureField,
  findVisualSignature,
  placeVisualSignature,
  signatureFieldValueStatus,
} from '@/engine/pdfium/visual-signatures';

const documents: PdfDocument[] = [];
const rect = { left: 100, bottom: 100, right: 300, top: 200 };
const image = {
  width: 4,
  height: 2,
  rgba: new Uint8Array([
    0, 0, 0, 128, 0, 0, 0, 128, 0, 0, 0, 128, 0, 0, 0, 128, 0, 0, 0, 128, 0, 0, 0, 128, 0, 0, 0,
    128, 0, 0, 0, 128,
  ]),
};
async function open(bytes: Uint8Array, password?: string) {
  const doc = await PdfDocument.open(bytes, password);
  documents.push(doc);
  return doc;
}
async function empty() {
  return open(await addSignatureField(await makeFixture('blank'), 0, rect, 'Approval'));
}
afterEach(() => {
  for (const doc of documents.splice(0)) doc.dispose();
});

describe('visual signature fields', () => {
  it('PDF empty signature field placement fits and preserves its explicit association', async () => {
    const doc = await empty();
    const target = captureSignatureField(doc, 0, 0)!;
    expect(target).not.toBeNull();
    const index = placeVisualSignature(doc, target, image, 'test-visual-signature');
    expect(index).toBe(1);
    expect(readAnnotations(doc, 0).find((a) => a.subtype === ANNOT.STAMP)!.rect).toEqual({
      left: 116,
      right: 284,
      bottom: 108,
      top: 192,
    });
    expect(findVisualSignature(doc, target)).toBe(index);
    const reopened = await open(doc.save());
    expect(findVisualSignature(reopened, target)).toBe(index);
    expect(captureSignatureField(reopened, 0, 0)).toBeNull();
    const bitmap = renderPage(reopened, 0, { scale: 1 });
    const at = ((842 - 150) * bitmap.width + 200) * 4;
    expect(bitmap.data[at]).toBeGreaterThan(110);
    expect(bitmap.data[at]).toBeLessThan(140);
  });

  it('PDF visual signatures never overwrite or complete a digital signature', async () => {
    const doc = await empty();
    updateField(doc, 0, 0, { flags: FIELD_FLAG.REQUIRED });
    const target = captureSignatureField(doc, 0, 0)!;
    expect(placeVisualSignature(doc, target, image, 'required-mark')).toBe(1);
    const reopened = await open(doc.save());
    expect(readFields(reopened, 0)[0]).toMatchObject({ required: true, value: '' });
    expect(countSignatures(reopened)).toBe(0);
    const annot = reopened.m.FPDFPage_GetAnnot(reopened.page(0), 0);
    expect(reopened.m.FPDFAnnot_GetValueType(annot, 'V')).toBe(0);
    reopened.m.FPDFPage_CloseAnnot(annot);
    const digital = await open(
      (
        await writeSignaturePlaceholder(await makeFixture('blank'), {
          pageIndex: 0,
          rect,
          fieldName: 'Digital',
        })
      ).bytes,
    );
    expect(signatureFieldValueStatus(digital, 0, 0)).toBe('present');
    expect(captureSignatureField(digital, 0, 0)).toBeNull();
  });

  it.each(['/V << /Type /Sig >>', '/Ff 1', ''])(
    'signature fields inherit read-only and digital values from parent field dictionaries, read once per document: %s',
    async (entry) => {
      const original = await empty();
      const field = captureSignatureField(original, 0, 0)!;
      const pdf = (await RawPdf.parse(original.save()))!;
      const parent = pdf.highestObjectNumber + 1;
      const widget = pdf
        .objectBody(field.objectNumber)!
        .replace(/\/FT\s*\/Sig/, '')
        .replace(/\/T\s*\(Approval\)/, '')
        .replace(/>>\s*$/, ` /Parent ${parent} 0 R >>`);
      const acro = Number(
        pdf.valueSpan(pdf.objectBody(pdf.rootNum)!, 'AcroForm')!.text.split(/\s+/)[0],
      );
      const bytes = appendRevision(pdf, [
        {
          num: acro,
          body: plainObject(
            pdf.objectBody(acro)!.replace(/\/Fields\s*\[[^\]]*\]/, `/Fields [${parent} 0 R]`),
          ),
        },
        { num: field.objectNumber, body: plainObject(widget) },
        {
          num: parent,
          body: plainObject(
            `<< /FT /Sig /T (Approval) /Kids [${field.objectNumber} 0 R] ${entry} >>`,
          ),
        },
      ])!;
      const inherited = await open(bytes);
      const save = vi.spyOn(inherited, 'save');
      expect(readFields(inherited, 0)[0]!.value).toBe('');
      expect(signatureFieldValueStatus(inherited, 0, 0)).toBe(
        entry.startsWith('/V') ? 'present' : 'empty',
      );
      if (entry) expect(captureSignatureField(inherited, 0, 0)).toBeNull();
      else expect(captureSignatureField(inherited, 0, 0)).not.toBeNull();
      // One structural snapshot serves every check of the same document.
      expect(save).toHaveBeenCalledOnce();
      // The real inherited-value fixture must not be accepted if its structural
      // snapshot is unavailable; an unreadable field never counts as complete.
      const unavailable = await open(bytes);
      vi.spyOn(unavailable, 'save').mockImplementation(() => {
        throw new Error('Snapshot unavailable');
      });
      expect(signatureFieldValueStatus(unavailable, 0, 0)).toBe('unreadable');
      expect(captureSignatureField(unavailable, 0, 0)).toBeNull();
    },
  );

  it('signature value status distinguishes empty visual marks and unreadable fields', async () => {
    const doc = await empty();
    expect(signatureFieldValueStatus(doc, 0, 0)).toBe('empty');
    placeVisualSignature(doc, captureSignatureField(doc, 0, 0)!, image, 'visual-only');
    expect(signatureFieldValueStatus(doc, 0, 0)).toBe('empty');
    expect(signatureFieldValueStatus(doc, 0, 1)).toBe('unreadable');
    doc.dispose();
    expect(signatureFieldValueStatus(doc, 0, 0)).toBe('unreadable');
  });

  it('moved visual signatures remain associated and deleting the stamp permits replacement', async () => {
    const doc = await empty();
    const target = captureSignatureField(doc, 0, 0)!;
    const index = placeVisualSignature(doc, target, image, 'first-mark')!;
    updateAnnotation(doc, 0, index, { translate: { dx: 200, dy: 300 } });
    expect(findVisualSignature(doc, target)).toBe(index);
    expect(captureSignatureField(doc, 0, 0)).toBeNull();
    deleteAnnotation(doc, 0, index);
    expect(findVisualSignature(doc, target)).toBeNull();
    const available = captureSignatureField(doc, 0, 0)!;
    expect(available).not.toBeNull();
    expect(placeVisualSignature(doc, available, image, 'second-mark')).toBe(1);
    expect(findVisualSignature(await open(doc.save()), available)).toBe(1);
  });

  it('signature placement rejects read-only and changed field targets without adding stamps', async () => {
    const doc = await empty();
    const target = captureSignatureField(doc, 0, 0)!;
    updateField(doc, 0, 0, { flags: FIELD_FLAG.READONLY });
    expect(captureSignatureField(doc, 0, 0)).toBeNull();
    expect(placeVisualSignature(doc, target, image, 'blocked')).toBeNull();
    updateField(doc, 0, 0, { flags: 0, rect: { ...rect, right: 400 } });
    expect(placeVisualSignature(doc, target, image, 'changed')).toBeNull();
    expect(readAnnotations(doc, 0).filter((a) => a.subtype === ANNOT.STAMP)).toHaveLength(0);
  });

  it('signature placement respects document form and annotation permissions', async () => {
    const doc = await empty();
    encryptDocument(doc, {
      userPassword: 'user',
      ownerPassword: 'owner',
      permissions: PERMISSION.PRINT | PERMISSION.FILL_FORMS,
    });
    const restricted = await open(doc.save(), 'user');
    expect(captureSignatureField(restricted, 0, 0)).toBeNull();
  });

  it('signature placement rejects invalid image pixels before changing the widget', async () => {
    const doc = await empty();
    const target = captureSignatureField(doc, 0, 0)!;
    expect(placeVisualSignature(doc, target, { ...image, width: 0 }, 'invalid')).toBeNull();
    expect(captureSignatureField(doc, 0, 0)).not.toBeNull();
    expect(readAnnotations(doc, 0, true)).toHaveLength(1);
  });
});
