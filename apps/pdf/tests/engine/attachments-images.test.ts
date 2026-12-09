// SPDX-License-Identifier: Apache-2.0
// Attached files and embedded images without the editor (docs/spec/pdf-agent.md, Attachments
// and images).
import { describe, expect, it } from 'vitest';
import { applyPdfOps, type PdfApplyEnv } from '@/headless/apply';
import { extractImages, imagesToPdf } from '@/engine/convert';
import { listAttachments } from '@/engine/pdfium/attachments';
import { PdfDocument } from '@/engine/pdfium/document';
import { makeFixture } from './helpers/fixtures';

const csv = new TextEncoder().encode('a,b\n1,2\n');
const env: PdfApplyEnv = {
  readFile: () => {
    throw new Error('not used');
  },
  readAttachment: (path) => {
    if (path !== 'in/data.csv') throw new Error('no such file');
    return csv;
  },
};

async function apply(bytes: Uint8Array, ops: unknown[]) {
  const result = await applyPdfOps(bytes, ops, env);
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return result;
}

describe('PDF attachments and images headless', () => {
  it('pdf_attachment_add, pdf_extract and pdf_attachment_remove round-trip a file', async () => {
    const added = await apply(await makeFixture('text'), [
      { op: 'pdf_attachment_add', file: 'in/data.csv', description: 'figures' },
    ]);
    const doc = await PdfDocument.open(added.bytes!);
    expect(listAttachments(doc)).toMatchObject([
      { name: 'data.csv', description: 'figures', size: csv.length },
    ]);
    doc.dispose();

    const again = await applyPdfOps(
      added.bytes!,
      [{ op: 'pdf_attachment_add', file: 'in/data.csv' }],
      env,
    );
    expect(again.ok || again.failure.error).toMatch(/already named "data.csv"/);

    const saved = await apply(added.bytes!, [
      { op: 'pdf_extract', what: 'attachment', name: 'data.csv' },
    ]);
    expect(saved.bytes).toBeNull();
    expect(saved.outputs).toMatchObject([{ suffix: '-data', ext: 'csv', bytes: csv }]);

    const removed = await apply(added.bytes!, [{ op: 'pdf_attachment_remove', name: 'data.csv' }]);
    const after = await PdfDocument.open(removed.bytes!);
    expect(listAttachments(after)).toEqual([]);
    after.dispose();

    const missing = await applyPdfOps(
      removed.bytes!,
      [{ op: 'pdf_attachment_remove', name: 'data.csv' }],
      env,
    );
    expect(missing.ok || missing.failure.error).toMatch(/No attached file is named/);
  });

  it('pdf_extract of an attachment keeps a hostile name inside the output folder', async () => {
    const added = await apply(await makeFixture('text'), [
      { op: 'pdf_attachment_add', file: 'in/data.csv', name: '../../etc/pass wd.sh/../x' },
    ]);
    const saved = await apply(added.bytes!, [
      { op: 'pdf_extract', what: 'attachment', name: '../../etc/pass wd.sh/../x' },
    ]);
    const [file] = saved.outputs;
    expect(file!.suffix).toMatch(/^-[\p{L}\p{N}_-]+$/u);
    expect(file!.ext).toBe('bin');
  });

  it('pdf_extract writes the page images', async () => {
    const solid = (w: number, h: number) => new Uint8Array(w * h * 4).fill(200);
    const pdf = await imagesToPdf([
      { width: 30, height: 20, rgba: solid(30, 20) },
      { width: 100, height: 70, rgba: solid(100, 70) },
    ]);
    const all = await apply(pdf, [{ op: 'pdf_extract', what: 'images' }]);
    expect(all.bytes).toBeNull();
    expect(all.outputs.map((o) => [o.suffix, o.ext, o.pages])).toEqual([
      ['-page1-image1', 'png', [1]],
      ['-page2-image1', 'png', [2]],
    ]);
    const big = await apply(pdf, [
      { op: 'pdf_extract', what: 'images', skipSmall: true, pages: [1, 2] },
    ]);
    expect(big.outputs.map((o) => o.pages)).toEqual([[2]]);
    const mixed = await applyPdfOps(pdf, [{ op: 'pdf_extract', what: 'images', name: 'x' }], env);
    expect(mixed.ok || mixed.failure.error).toMatch(/name: only with what "attachment"/);
  });

  it('extractImages stops one image past its max, before decoding the rest', async () => {
    const solid = (w: number, h: number) => new Uint8Array(w * h * 4).fill(90);
    const pdf = await imagesToPdf(
      [1, 2, 3].map(() => ({ width: 8, height: 8, rgba: solid(8, 8) })),
    );
    const doc = await PdfDocument.open(pdf);
    try {
      const pages: number[] = [];
      const capped = await extractImages(doc, undefined, (done) => pages.push(done), { max: 1 });
      expect(capped).toHaveLength(2);
      // the third page is never read
      expect(pages).toEqual([1, 2]);
      expect(await extractImages(doc)).toHaveLength(3);
    } finally {
      doc.dispose();
    }
  });
});
