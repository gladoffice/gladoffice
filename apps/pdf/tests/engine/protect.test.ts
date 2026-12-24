// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  encryptDocument,
  isEncrypted,
  PERMISSION,
  readPermissions,
  removeEncryption,
} from '@/engine/pdfium/security';
import {
  applyRedactions,
  FPDF_ANNOT_REDACT,
  listRedactions,
  markAreaRedaction,
  markTextRedaction,
} from '@/engine/pdfium/redact';
import { searchPage } from '@/engine/pdfium/textsel';
import { extractPageText } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { get, readCanonicalPdf, type Value } from '@/engine/pdfdoc/compact';
import { makeFixture } from './helpers/fixtures';

describe('security', () => {
  it('encrypts with permissions and removes encryption again', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    encryptDocument(doc, {
      userPassword: 'open',
      ownerPassword: 'owner',
      permissions: PERMISSION.PRINT | PERMISSION.FILL_FORMS,
    });
    const encrypted = doc.save();
    doc.dispose();
    await expect(PdfDocument.open(encrypted)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
    const asUser = await PdfDocument.open(encrypted, 'open');
    expect(isEncrypted(asUser)).toBe(true);
    const perms = readPermissions(asUser);
    expect(perms.print).toBe(true);
    expect(perms.fillForms).toBe(true);
    expect(perms.modify).toBe(false);
    expect(perms.copy).toBe(false);
    expect(extractPageText(asUser, 0)).toContain('Hello');
    expect(() => removeEncryption(asUser, 'wrong')).toThrow();
    removeEncryption(asUser, 'owner');
    const plain = asUser.saveWithoutSecurity();
    asUser.dispose();
    const re = await PdfDocument.open(plain);
    expect(isEncrypted(re)).toBe(false);
    expect(extractPageText(re, 0)).toContain('Hello');
    re.dispose();
  });

  it('password protection encrypts with AES-256', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    encryptDocument(doc, { userPassword: 'open', ownerPassword: 'owner', permissions: -1 });
    const encrypted = doc.save();
    doc.dispose();
    const pdf = readCanonicalPdf(encrypted);
    const deref = (value: Value | undefined) =>
      value?.kind === 'ref' ? pdf.object(value.num).value : value;
    const dict = deref(get(pdf.trailer, 'Encrypt'))!;
    const atom = (value: Value | undefined) => (value?.kind === 'atom' ? value.raw : null);
    expect(atom(get(dict, 'Filter'))).toBe('/Standard');
    // V 5 with R 6 is the AES-256 security handler of PDF 2.0 (ISO 32000-2, 7.6.4).
    expect(atom(get(dict, 'V'))).toBe('5');
    expect(atom(get(dict, 'R'))).toBe('6');
    const streams = atom(get(dict, 'StmF'))!.slice(1);
    const filter = deref(get(deref(get(dict, 'CF'))!, streams))!;
    expect(atom(get(filter, 'CFM'))).toBe('/AESV3');
    expect(atom(get(dict, 'StrF'))).toBe(atom(get(dict, 'StmF')));
  });
});

describe('redaction', () => {
  it('marks text, applies, and the text is really gone', async () => {
    let doc = await PdfDocument.open(await makeFixture('text'));
    const hit = searchPage(doc, 0, 'True')[0]!;
    markTextRedaction(doc, 0, hit.rects, 'REDACTED');
    markAreaRedaction(doc, 0, { left: 400, bottom: 100, right: 500, top: 200 });
    const marks = listRedactions(doc);
    expect(marks).toHaveLength(2);
    expect(marks[0]!.mark.subtype).toBe(FPDF_ANNOT_REDACT);
    const bytes = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(bytes);
    expect(listRedactions(doc)).toHaveLength(2);
    expect((await applyRedactions(doc)).pages).toHaveLength(1);
    const saved = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(saved);
    const text = extractPageText(doc, 0);
    expect(text).toContain('Hello');
    expect(text).not.toContain('True');
    expect(listRedactions(doc)).toHaveLength(0);
    // Black box where the word was.
    const r = hit.rects[0]!;
    const bmp = renderPage(doc, 0, { scale: 1 });
    const i =
      (Math.round(842 - (r.top + r.bottom) / 2) * bmp.width + Math.round((r.left + r.right) / 2)) *
      4;
    expect(bmp.data[i]!).toBeLessThan(40);
    doc.dispose();
  });

  it('can rasterise the redacted pages', async () => {
    let doc = await PdfDocument.open(await makeFixture('text'));
    const hit = searchPage(doc, 0, 'Hello')[0]!;
    markTextRedaction(doc, 0, hit.rects);
    await applyRedactions(doc, { rasterizePages: true, dpi: 100 });
    const saved = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(saved);
    expect(extractPageText(doc, 0).trim()).toBe('');
    const bmp = renderPage(doc, 0, { scale: 0.5 });
    let dark = 0;
    for (let i = 0; i < bmp.data.length; i += 4) if (bmp.data[i]! < 60) dark++;
    expect(dark).toBeGreaterThan(50); // the remaining text and the black box are still drawn as pixels
    doc.dispose();
  });
});
