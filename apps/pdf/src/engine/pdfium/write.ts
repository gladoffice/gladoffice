// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import { withSpaces } from '../pdfdoc/scrub';
import { heapU8, withAlloc, writeI32 } from './memory';
import type { Pdfium } from './module';

/** `FPDF_SaveAsCopy` flags. */
export const INCREMENTAL = 1;
export const FULL = 2;
export const WITHOUT_SECURITY = 3;

/**
 * A document as PDFium writes it, taken block by block: PDFium's own file writer doubles its
 * buffer as it grows, in WASM memory that is never given back (1.9 GB for a 300 MB file).
 * `size` is about how large it will be. The result can be a view of a larger buffer.
 */
export function writeDocument(m: Pdfium, handle: number, flags: number, size = 0): Uint8Array {
  let out = new Uint8Array(size + 0x10000);
  let used = 0;
  const { addFunction, removeFunction } = m.pdfium;
  const block = addFunction((_writer: number, data: number, length: number) => {
    // an error must not unwind PDFium's stack: 0 has it stop and fail
    try {
      if (used + length > out.length) {
        const larger = new Uint8Array(Math.ceil(1.25 * (used + length)));
        larger.set(out.subarray(0, used));
        out = larger;
      }
      out.set(heapU8(m).subarray(data, data + length), used);
      used += length;
      return 1;
    } catch {
      return 0;
    }
  }, 'iiii');
  try {
    // FPDF_FILEWRITE: its version, then the function
    return withAlloc(m, 8, (writer) => {
      writeI32(m, writer, 1);
      writeI32(m, writer + 4, block);
      if (!m.FPDF_SaveAsCopy(handle, writer, flags))
        throw new PdfError('SAVE', 'PDFium could not serialise the document');
      return withSpaces(out.subarray(0, used));
    });
  } finally {
    removeFunction(block);
  }
}
