// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { closeXrefGaps } from '@/engine/pdfium/xref';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

/** A tiny file whose table lists objects 0-2 and 4 (object 3 was dropped). */
function sparse(extraTrailer = ''): Uint8Array {
  const objs = [
    '1 0 obj\r\n<</Type/Catalog/Pages 2 0 R>>\r\nendobj\r\n',
    '2 0 obj\r\n<</Type/Pages/Kids[4 0 R]/Count 1>>\r\nendobj\r\n',
    '4 0 obj\r\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>\r\nendobj\r\n',
  ];
  let body = '%PDF-1.4\r\n';
  const offsets: number[] = [];
  for (const o of objs) {
    offsets.push(body.length);
    body += o;
  }
  const at = body.length;
  const e = (n: number) => `${String(n).padStart(10, '0')} 00000 n\r\n`;
  body += `xref\r\n0 3\r\n0000000000 65535 f\r\n${e(offsets[0]!)}${e(offsets[1]!)}4 1\r\n${e(offsets[2]!)}`;
  body += `trailer\r\n<</Size 5/Root 1 0 R${extraTrailer}>>\r\nstartxref\r\n${at}\r\n%%EOF\r\n`;
  return enc(body);
}

describe('closeXrefGaps', () => {
  it('lists a dropped object as free, keeping every offset and startxref', () => {
    const before = sparse();
    const out = dec(closeXrefGaps(before));
    const xref = out.slice(out.indexOf('\r\nxref\r\n') + 2, out.indexOf('trailer'));
    expect(xref.split('\r\n').slice(0, 7)).toEqual([
      'xref',
      '0 5',
      '0000000003 65535 f', // free list: 0 -> 3 -> 0
      expect.stringMatching(/ 00000 n$/),
      expect.stringMatching(/ 00000 n$/),
      '0000000000 00001 f',
      expect.stringMatching(/ 00000 n$/),
    ]);
    // The table still starts where startxref says; the objects did not move.
    const start = Number(/startxref\r\n(\d+)/.exec(out)![1]);
    expect(out.slice(start, start + 4)).toBe('xref');
    expect(out.slice(0, start)).toBe(dec(before).slice(0, start));
  });

  it('leaves incremental updates and complete tables alone', () => {
    const incremental = sparse('/Prev 9');
    expect(closeXrefGaps(incremental)).toBe(incremental);
    const complete = closeXrefGaps(sparse());
    expect(closeXrefGaps(complete)).toBe(complete);
  });
});
