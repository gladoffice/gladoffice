// SPDX-License-Identifier: Apache-2.0
/**
 * Compatibility layer for the Stirling-derived editor core: the handful of
 * helpers it imported from Stirling's `pdfiumService`, implemented on top of
 * GladOffice PDF's engine.
 */
import { getPdfium, type Pdfium } from '../pdfium/module';
import { writeBytes, free } from '../pdfium/memory';

export { getPdfium as getPdfiumModule };

/** Runtime helpers Emscripten exposes on `m.pdfium` beyond the typed surface. */
export interface ExtendedPdfiumRuntime {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  UTF8ToString(ptr: number): string;
  UTF16ToString(ptr: number): string;
  stringToUTF16(str: string, ptr: number, maxBytes: number): void;
}

export const FPDF_ERR_SUCCESS = 0;
export const FPDF_ERR_UNKNOWN = 1;
export const FPDF_ERR_FILE = 2;
export const FPDF_ERR_FORMAT = 3;
export const FPDF_ERR_PASSWORD = 4;
export const FPDF_ERR_SECURITY = 5;
export const FPDF_ERR_PAGE = 6;

function pdfiumOpenErrorMessage(code: number): string {
  switch (code) {
    case FPDF_ERR_FILE:
      return 'File not found or could not be opened';
    case FPDF_ERR_FORMAT:
      return 'File is not a PDF or is corrupted';
    case FPDF_ERR_PASSWORD:
      return 'Password required or incorrect';
    case FPDF_ERR_SECURITY:
      return 'Unsupported security scheme';
    case FPDF_ERR_PAGE:
      return 'Page not found or content error';
    default:
      return `PDFium error ${code}`;
  }
}

export class PdfiumOpenError extends Error {
  readonly code: number;
  constructor(code: number) {
    super(pdfiumOpenErrorMessage(code));
    this.name = 'PdfiumOpenError';
    this.code = code;
  }
}

const docDataPtrs = new Map<number, number>();

/** Load bytes into PDFium and return the document pointer (see `closeDocAndFreeBuffer`). */
export async function openRawDocument(
  data: ArrayBuffer | Uint8Array,
  password?: string,
): Promise<number> {
  const m = await getPdfium();
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const ptr = writeBytes(m, bytes);
  const docPtr = m.FPDF_LoadMemDocument64(ptr, bytes.length, password ?? '');
  if (!docPtr) {
    free(m, ptr);
    throw new PdfiumOpenError(m.FPDF_GetLastError());
  }
  docDataPtrs.set(docPtr, ptr);
  return docPtr;
}

export function closeDocAndFreeBuffer(m: Pdfium, docPtr: number): void {
  m.FPDF_CloseDocument(docPtr);
  const dataPtr = docDataPtrs.get(docPtr);
  if (dataPtr) {
    free(m, dataPtr);
    docDataPtrs.delete(docPtr);
  }
}

const utf16 = new TextDecoder('utf-16le');

// These two go through `m.pdfium.HEAPU8` (which Emscripten keeps current
// across memory growth) rather than `wasmExports.memory`, so the ported unit
// tests' minimal module mocks keep working.
function runtime(m: Pdfium): ExtendedPdfiumRuntime {
  return m.pdfium as unknown as ExtendedPdfiumRuntime;
}

/** Decode a NUL-terminated UTF-16LE string of `byteLen` bytes (including the NUL). */
export function readUtf16(m: Pdfium, ptr: number, byteLen: number): string {
  if (byteLen <= 2 || !ptr) return '';
  const bytes = runtime(m).HEAPU8.subarray(ptr, ptr + byteLen);
  return utf16.decode(bytes).replace(/\0+$/, '');
}

/** Allocate and fill a NUL-terminated UTF-16LE buffer. The caller frees it. */
export function writeUtf16(m: Pdfium, str: string): number {
  const buf = new Uint8Array((str.length + 1) * 2);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < str.length; i++) view.setUint16(i * 2, str.charCodeAt(i), true);
  const ptr = (m.pdfium.wasmExports as unknown as { malloc: (n: number) => number }).malloc(
    buf.length,
  );
  runtime(m).HEAPU8.set(buf, ptr);
  return ptr;
}
