// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import * as batch from '@/engine/batch';
import { batchArchive, outputName, type BatchStep } from '@/engine/batch';
import { decorate } from '@/engine/pdfium/decorate';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { readPageImages } from '@/engine/pdfium/page-images';
import { makeFixture } from './helpers/fixtures';
const bates: BatchStep = {
  kind: 'bates',
  options: {
    start: 1,
    digits: 4,
    prefix: 'FILE-',
    suffix: '',
    position: 'bottom-right',
    margin: 24,
    style: { font: 'Helvetica', size: 10, color: { r: 0, g: 0, b: 0, a: 255 } },
  },
};
const mark: batch.BatchOptions['mark'] = async (bytes, password, edit) => {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return (await decorate(doc, edit))!;
  } finally {
    doc.dispose();
  }
};
const processBatch = (
  inputs: Parameters<typeof batch.processBatch>[0],
  steps: BatchStep[],
  options: Partial<batch.BatchOptions> = {},
) => batch.processBatch(inputs, steps, { mark, ...options });
describe('batch processing', () => {
  it('isolates failures, keeps Bates numbers contiguous and makes collision-free archives', async () => {
    const bytes = await makeFixture('two-pages'),
      original = bytes.slice();
    const result = await processBatch(
      [
        { name: 'case.pdf', bytes },
        { name: 'broken.pdf', bytes: new Uint8Array([1, 2]) },
        { name: 'CASE.pdf', bytes },
      ],
      [{ kind: 'rotate', turns: 1 }, bates],
    );
    expect(result.records.map((r) => r.status)).toEqual(['done', 'failed', 'done']);
    expect(result.records[0]!.lastBates).toBe(2);
    expect(result.records[2]!.firstBates).toBe(3);
    expect(result.records[2]!.output).toBe('CASE-processed-2.pdf');
    expect(bytes).toEqual(original);
    const archive = unzipSync(await batchArchive(result));
    const manifest = JSON.parse(strFromU8(archive['manifest.json']!));
    expect(manifest.files).toHaveLength(3);
    const doc = await PdfDocument.open(archive[result.records[2]!.output!]!);
    expect(extractPageText(doc, 0)).toContain('FILE-0003');
    expect(extractPageText(doc, 1)).toContain('FILE-0004');
    expect(doc.pageInfo(0).rotation).toBe(1);
    doc.dispose();
  });
  it('discards an in-flight job when cancelled and leaves earlier successes downloadable', async () => {
    const bytes = await makeFixture('two-pages'),
      abort = new AbortController();
    const result = await processBatch(
      [
        { name: 'a.pdf', bytes },
        { name: 'b.pdf', bytes },
        { name: 'c.pdf', bytes },
      ],
      [bates, { kind: 'flatten' }],
      {
        signal: abort.signal,
        onProgress: (_records, current, _total, page) => {
          if (current === 1 && page === 2) abort.abort();
        },
      },
    );
    expect(result.records.map((r) => r.status)).toEqual(['done', 'cancelled', 'cancelled']);
    expect(Object.keys(result.files)).toHaveLength(1);
  });
  it('requires sufficient permissions and never writes passwords in its report', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    encryptDocument(doc, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: PERMISSION.PRINT,
    });
    const bytes = doc.save();
    doc.dispose();
    const result = await processBatch(
      [
        { name: 'locked.pdf', bytes, password: 'reader' },
        { name: 'locked.pdf', bytes, password: 'owner' },
      ],
      [bates],
    );
    expect(result.records.map((r) => r.status)).toEqual(['failed', 'done']);
    expect(JSON.stringify(result.records)).not.toContain('reader');
    const opened = await PdfDocument.open(Object.values(result.files)[0]!, 'reader');
    expect(extractPageText(opened, 0)).toContain('FILE-0001');
    opened.dispose();
  });
  it('batch watermarks, flattens and compresses every file of the archive', async () => {
    const source = await PdfDocument.open(await makeFixture('two-pages'));
    createField(source, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 700, right: 300, top: 724 },
      name: 'email',
      value: 'ada@example.org',
    });
    const size = 600;
    // opaque and with grain, as a photo: transparency and what a JPEG makes larger stay as they are
    const rgba = Uint8Array.from({ length: size * size * 4 }, (_, i) =>
      i % 4 === 3 ? 255 : Math.imul(i, 0x9e3779b1) >>> 24,
    );
    // 600 px over one inch: 600 dpi, which the 150 dpi limit resamples
    insertObject(
      source,
      0,
      createImageObject(source, 0, { rgba, width: size, height: size }, 300, 300, 72, 72),
    );
    generateContent(source, 0);
    const bytes = source.save();
    source.dispose();
    const result = await processBatch(
      [{ name: 'form.pdf', bytes }],
      [
        { kind: 'watermark', text: 'CONFIDENTIAL' },
        { kind: 'flatten' },
        { kind: 'compress', maxDpi: 150, jpegQuality: 75, removeMetadata: true },
      ],
    );
    expect(result.records.map((r) => r.status)).toEqual(['done']);
    const archive = unzipSync(await batchArchive(result));
    const doc = await PdfDocument.open(archive['form-processed.pdf']!);
    try {
      expect(extractPageText(doc, 0)).toContain('CONFIDENTIAL');
      expect(extractPageText(doc, 1)).toContain('CONFIDENTIAL');
      expect(readFields(doc, 0)).toEqual([]);
      expect(extractPageText(doc, 0)).toContain('ada@example.org');
      expect(readPageImages(doc, 0).map((image) => image.pixels)).toEqual([
        { width: 150, height: 150 },
      ]);
    } finally {
      doc.dispose();
    }
  });
  it('batch refuses an empty or over-long watermark per file and more than five steps', async () => {
    const bytes = await makeFixture('blank');
    const result = await processBatch(
      [{ name: 'a.pdf', bytes }],
      [{ kind: 'watermark', text: '   ' }],
    );
    expect(result.records).toMatchObject([
      { status: 'failed', error: 'Use a watermark of 1–500 characters' },
    ]);
    const long = await processBatch(
      [{ name: 'a.pdf', bytes }],
      [{ kind: 'watermark', text: 'x'.repeat(501) }],
    );
    expect(long.records).toMatchObject([{ status: 'failed' }]);
    expect(Object.keys(long.files)).toEqual([]);
    const six = [
      { kind: 'rotate', turns: 1 },
      { kind: 'watermark', text: 'A' },
      bates,
      { kind: 'flatten' },
      { kind: 'compress', maxDpi: 150, jpegQuality: 75, removeMetadata: false },
      { kind: 'rotate', turns: 2 },
    ] as BatchStep[];
    await expect(processBatch([{ name: 'a.pdf', bytes }], six)).rejects.toThrow(/at most once/);
    await expect(processBatch([{ name: 'a.pdf', bytes }], six.slice(0, 5))).resolves.toBeTruthy();
  });
  it('normalizes unsafe archive names', () => {
    expect(outputName('../../CON.pdf', new Set())).toBe('_CON-processed.pdf');
    expect(outputName('C:\\folder\\hello.pdf', new Set())).toBe('hello-processed.pdf');
  });
});
