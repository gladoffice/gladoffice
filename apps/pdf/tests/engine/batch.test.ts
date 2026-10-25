// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { processBatch, batchArchive, outputName, type BatchStep } from '@/engine/batch';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';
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
      [bates],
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
  it('normalizes unsafe archive names', () => {
    expect(outputName('../../CON.pdf', new Set())).toBe('_CON-processed.pdf');
    expect(outputName('C:\\folder\\hello.pdf', new Set())).toBe('hello-processed.pdf');
  });
});
