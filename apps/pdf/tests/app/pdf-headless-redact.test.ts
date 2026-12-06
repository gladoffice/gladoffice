// SPDX-License-Identifier: Apache-2.0
// Redaction, metadata removal and hidden data without the editor (docs/spec/pdf-agent.md,
// Command line and MCP).
import { describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { textPdf } from './helpers/agent-ops';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { addAttachment, listAttachments } from '@/engine/pdfium/attachments';
import { allFields, createField, FIELD } from '@/engine/pdfium/forms';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { listRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { createSelfSignedId, signDocument } from '@/engine/sign';
import { applyPdfOps } from '@/headless/apply';
import { cleanPdfHiddenData, inspectPdfHiddenData } from '@/headless/hidden-data';

const env = { readFile: () => new Uint8Array() };

async function withDoc<T>(bytes: Uint8Array, read: (doc: PdfDocument) => T): Promise<T> {
  const doc = await PdfDocument.open(bytes);
  try {
    return read(doc);
  } finally {
    doc.dispose();
  }
}

async function edit(bytes: Uint8Array, change: (doc: PdfDocument) => void) {
  const doc = await PdfDocument.open(bytes);
  change(doc);
  const out = doc.save();
  doc.dispose();
  return out;
}

const texts = (bytes: Uint8Array) =>
  withDoc(bytes, (doc) => [extractPageText(doc, 0), extractPageText(doc, 1)]);

/** The box around `text` on a zero-based page, padded by 2 points. */
const around = (bytes: Uint8Array, page: number, text: string) =>
  withDoc(bytes, (doc) => {
    const boxes = searchPage(doc, page, text)[0]!.rects;
    return {
      left: Math.min(...boxes.map((box) => box.left)) - 2,
      bottom: Math.min(...boxes.map((box) => box.bottom)) - 2,
      right: Math.max(...boxes.map((box) => box.right)) + 2,
      top: Math.max(...boxes.map((box) => box.top)) + 2,
    };
  });

async function signed(): Promise<Uint8Array> {
  const { id } = await createSelfSignedId({ name: 'Headless Test', password: 'test', days: 1 });
  return signDocument(await textPdf(), { id, pageIndex: 0 });
}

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

  it('pdf apply removes the metadata as Remove metadata does', async () => {
    const source = await edit(await textPdf(), (doc) =>
      writeMetadata(doc, { title: 'Secret plan', author: 'Ada', custom: { Project: 'X' } }),
    );
    const result = await applyPdfOps(source, [{ op: 'pdf_metadata_remove' }], env);
    const meta = await withDoc((result as { bytes: Uint8Array }).bytes, readMetadata);
    expect(meta).toMatchObject({ title: '', author: '', custom: {} });
  });
});

describe('PDF hidden data', () => {
  it('inspect lists the Info, comments, attachments and form data, and clean removes those picked', async () => {
    const source = await edit(await textPdf(), (doc) => {
      writeMetadata(doc, { title: 'Secret plan', author: 'Ada' });
      createAnnotation(doc, 0, {
        subtype: ANNOT.TEXT,
        rect: { left: 40, bottom: 300, right: 60, top: 320 },
        contents: 'Cut this',
        author: 'Ada',
      });
      addAttachment(doc, 'notes.txt', new TextEncoder().encode('hidden'));
      createField(doc, 1, {
        type: FIELD.TEXTFIELD,
        name: 'Salary',
        value: '90000',
        rect: { left: 40, bottom: 500, right: 200, top: 520 },
      });
    });
    const found = await inspectPdfHiddenData(source);
    expect(found).toEqual([
      {
        category: 'properties',
        count: expect.any(Number),
        items: expect.arrayContaining(['title: Secret plan', 'author: Ada']),
      },
      { category: 'comments', count: 1, items: ['page 1: Ada: Cut this'] },
      { category: 'attachments', count: 1, items: ['notes.txt (6 bytes)'] },
      { category: 'form-data', count: 1, items: ['Salary'] },
    ]);
    const cleaned = await cleanPdfHiddenData(source, ['comments', 'attachments', 'form-data']);
    expect(await withDoc(cleaned, (doc) => allFields(doc)[0]!.field.value)).toBe('');
    expect(await withDoc(cleaned, (doc) => readAnnotations(doc, 0))).toEqual([]);
    expect(await withDoc(cleaned, listAttachments)).toEqual([]);
    expect((await withDoc(cleaned, readMetadata)).title).toBe('Secret plan');
    expect((await inspectPdfHiddenData(cleaned)).map((f) => f.category)).toEqual(['properties']);
  });

  it('clean refuses a signed PDF', async () => {
    await expect(cleanPdfHiddenData(await signed(), ['properties'])).rejects.toThrow(/signed PDF/);
  });
});
