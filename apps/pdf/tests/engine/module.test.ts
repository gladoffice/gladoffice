// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import './helpers/pdfium';
import { getPdfium } from '@/engine/pdfium/module';
import { alloc, heapU8, readUtf16, withAlloc, writeUtf16, free } from '@/engine/pdfium/memory';
import { isPdfError } from '@/engine/errors';

describe('pdfium module', () => {
  it('initialises and creates a document', async () => {
    const m = await getPdfium();
    const doc = m.FPDF_CreateNewDocument();
    expect(doc).not.toBe(0);
    const page = m.FPDFPage_New(doc, 0, 595, 842);
    expect(m.FPDF_GetPageCount(doc)).toBe(1);
    m.FPDF_ClosePage(page);
    m.FPDF_CloseDocument(doc);
  });

  it('round-trips utf16 helpers', async () => {
    const m = await getPdfium();
    const { ptr, len } = writeUtf16(m, 'héllo');
    expect(len).toBe((5 + 1) * 2);
    const s = readUtf16(m, (buf, n) => {
      if (buf) heapU8(m).copyWithin(buf, ptr, ptr + Math.min(n, len));
      return len;
    });
    expect(s).toBe('héllo');
    free(m, ptr);
    withAlloc(m, 4, (p) => expect(p).not.toBe(0));
  });

  it('reports a failed allocation as OUT_OF_MEMORY', async () => {
    const m = await getPdfium();
    let error: unknown;
    try {
      alloc(m, 0xfff00000);
    } catch (e) {
      error = e;
    }
    expect(isPdfError(error, 'OUT_OF_MEMORY')).toBe(true);
    withAlloc(m, 4, (p) => expect(p).not.toBe(0));
  });
});
