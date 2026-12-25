// SPDX-License-Identifier: Apache-2.0
// Redaction and metadata removal without the editor (docs/spec/pdf-agent.md, Command line
// and MCP).
import { describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { textPdf } from './helpers/agent-ops';
import { edit, signed, withDoc } from './helpers/headless';
import { PdfDocument } from '@/engine/pdfium/document';
import { addSignatureField } from '@/engine/sign';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { listRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { ALL_PERMISSIONS, encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { applyPdfOps } from '@/headless/apply';

const env = { readFile: () => new Uint8Array() };

const texts = (bytes: Uint8Array) =>
  withDoc(bytes, (doc) => [extractPageText(doc, 0), extractPageText(doc, 1)]);

/** The box around `text` on a zero-based page, padded by 2 points. */
const around = (bytes: Uint8Array, page: number, text: string, password?: string) =>
  withDoc(
    bytes,
    (doc) => {
      const boxes = searchPage(doc, page, text)[0]!.rects;
      return {
        left: Math.min(...boxes.map((box) => box.left)) - 2,
        bottom: Math.min(...boxes.map((box) => box.bottom)) - 2,
        right: Math.max(...boxes.map((box) => box.right)) + 2,
        top: Math.max(...boxes.map((box) => box.top)) + 2,
      };
    },
    password,
  );

describe('headless redaction', () => {
  it('pdf apply redacts exact text and the text is gone after reopening', async () => {
    const source = await textPdf([[0, 'Keep this']]);
    const result = await applyPdfOps(
      source,
      [
        { op: 'pdf_redact_text', page: 1, find: 'Page one' },
        { op: 'pdf_redact_text', targets: [{ page: 2, find: 'two' }] },
      ],
      env,
    );
    expect(result).toMatchObject({ ok: true, records: ['redacted 1 phrase', 'redacted 1 phrase'] });
    const [first, second] = await texts((result as { bytes: Uint8Array }).bytes);
    expect(first).not.toContain('Page one');
    expect(first).toContain('Keep this');
    expect(second).not.toContain('two');
    expect(second).toContain('Page');
  });

  it('pdf apply redacts areas and applies the Redact marks saved in the file', async () => {
    const source = await textPdf([[0, 'Keep this']]);
    const area = await applyPdfOps(
      source,
      [{ op: 'pdf_redact_area', areas: [{ page: 1, rect: await around(source, 0, 'Page one') }] }],
      env,
    );
    expect(area.ok).toBe(true);
    const [first] = await texts((area as { bytes: Uint8Array }).bytes);
    expect(first).not.toContain('Page one');
    expect(first).toContain('Keep this');

    // an area and a phrase of one page go together
    const both = await applyPdfOps(
      source,
      [
        { op: 'pdf_redact_area', areas: [{ page: 1, rect: await around(source, 0, 'Page one') }] },
        { op: 'pdf_redact_text', page: 1, find: 'this' },
      ],
      env,
    );
    expect(both).toMatchObject({ ok: true, warnings: [] });
    expect((await texts((both as { bytes: Uint8Array }).bytes))[0]!.trim()).toBe('Keep');

    const mark = await around(source, 1, 'Page two');
    const marked = await edit(source, (doc) => markAreaRedaction(doc, 1, mark));
    const pending = await applyPdfOps(
      marked,
      [{ op: 'pdf_redact_text', page: 1, find: 'Page one' }],
      env,
    );
    expect(pending).toMatchObject({ ok: false, failure: { index: 0, reason: 'op_rejected' } });
    const applied = await applyPdfOps(marked, [{ op: 'pdf_redactions_apply' }], env);
    expect(applied).toMatchObject({ ok: true, records: ['applied 1 redaction mark'] });
    const bytes = (applied as { bytes: Uint8Array }).bytes;
    expect((await texts(bytes))[1]).not.toContain('Page two');
    expect(await withDoc(bytes, listRedactions)).toEqual([]);
    const none = await applyPdfOps(source, [{ op: 'pdf_redactions_apply' }], env);
    expect(none).toMatchObject({ ok: false, failure: { error: /no pending redaction marks/ } });
  });

  it('pdf apply refuses every redaction on a signed source', async () => {
    const source = await signed();
    for (const op of [
      { op: 'pdf_redact_text', page: 1, find: 'Page one' },
      {
        op: 'pdf_redact_area',
        areas: [{ page: 1, rect: { left: 0, bottom: 0, right: 10, top: 10 } }],
      },
      { op: 'pdf_redactions_apply' },
    ])
      expect(await applyPdfOps(source, [op], env)).toMatchObject({
        ok: false,
        failure: { error: /signed PDF/ },
      });
  });

  it('pdf apply refuses area and text redaction without the copy permission', async () => {
    const doc = await PdfDocument.open(await textPdf());
    encryptDocument(doc, {
      userPassword: 'user',
      ownerPassword: 'owner',
      permissions: ALL_PERMISSIONS & ~PERMISSION.COPY,
    });
    const source = doc.save();
    doc.dispose();
    const options = { ...env, password: 'user' };
    for (const op of [
      { op: 'pdf_redact_text', page: 1, find: 'Page one' },
      {
        op: 'pdf_redact_area',
        areas: [{ page: 1, rect: await around(source, 0, 'Page one', 'user') }],
      },
    ])
      expect(await applyPdfOps(source, [op], options)).toMatchObject({
        ok: false,
        failure: { error: /permissions do not allow redaction/ },
      });
    // the owner may do everything
    expect(
      await applyPdfOps(source, [{ op: 'pdf_redact_text', page: 1, find: 'Page one' }], {
        ...env,
        password: 'owner',
      }),
    ).toMatchObject({ ok: true });
  });

  it('pdf apply refuses to apply saved Redact marks without the modify or the copy permission', async () => {
    // pdf-agent.md, Redaction: all three redaction ops need modify and copy
    const plain = await textPdf();
    const mark = await around(plain, 1, 'Page two');
    const marked = await edit(plain, (doc) => markAreaRedaction(doc, 1, mark));
    for (const missing of [PERMISSION.COPY, PERMISSION.MODIFY]) {
      const doc = await PdfDocument.open(marked);
      encryptDocument(doc, {
        userPassword: 'user',
        ownerPassword: 'owner',
        permissions: ALL_PERMISSIONS & ~missing,
      });
      const source = doc.save();
      doc.dispose();
      expect(await withDoc(source, (opened) => listRedactions(opened).length, 'owner')).toBe(1);
      expect(
        await applyPdfOps(source, [{ op: 'pdf_redactions_apply' }], { ...env, password: 'user' }),
        `without ${missing}`,
      ).toMatchObject({ ok: false, failure: { error: /permissions do not allow redaction/ } });
      expect(
        await applyPdfOps(source, [{ op: 'pdf_redactions_apply' }], { ...env, password: 'owner' }),
      ).toMatchObject({ ok: true, records: ['applied 1 redaction mark'] });
    }
  });

  it('pdf apply redacts text in a PDF with a blank signature field', async () => {
    const source = await addSignatureField(
      await textPdf(),
      1,
      { left: 40, bottom: 500, right: 200, top: 540 },
      'Sign here',
    );
    expect(await withDoc(source, (doc) => doc.m.FPDF_GetSignatureCount(doc.handle))).toBe(1);
    const result = await applyPdfOps(
      source,
      [{ op: 'pdf_redact_text', page: 1, find: 'Page one' }],
      env,
    );
    expect(result).toMatchObject({ ok: true });
    expect((await texts((result as { bytes: Uint8Array }).bytes))[0]).not.toContain('Page one');
  });

  it('pdf apply removes the metadata as Remove metadata does', async () => {
    const source = await edit(await textPdf(), (doc) =>
      writeMetadata(doc, { title: 'Secret plan', author: 'Ada', custom: { Project: 'X' } }),
    );
    const result = await applyPdfOps(source, [{ op: 'pdf_metadata_remove' }], env);
    const meta = await withDoc((result as { bytes: Uint8Array }).bytes, readMetadata);
    expect(meta).toMatchObject({ title: '', author: '', custom: {} });
  });

  it('pdf apply refuses metadata removal on a signed source', async () => {
    const source = await signed();
    for (const op of [
      { op: 'pdf_metadata_remove' },
      { op: 'pdf_compress', quality: 'high', removeMetadata: true },
    ])
      expect(await applyPdfOps(source, [op], env)).toMatchObject({
        ok: false,
        failure: { error: /signed PDF/ },
      });
  });

  it('pdf apply refuses an area outside the visible page', async () => {
    const result = await applyPdfOps(
      await textPdf(),
      [
        {
          op: 'pdf_redact_area',
          areas: [{ page: 1, rect: { left: 5000, bottom: 5000, right: 5100, top: 5100 } }],
        },
      ],
      env,
    );
    expect(result).toMatchObject({ ok: false, failure: { error: /outside the visible page/ } });
  });
});
