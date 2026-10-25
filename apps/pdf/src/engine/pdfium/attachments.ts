// SPDX-License-Identifier: Apache-2.0
/** Embedded files (document attachments). */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { readI32, readUtf16, withAlloc, withUtf16, writeBytes, free } from './memory';

export interface Attachment {
  index: number;
  name: string;
  description: string;
  mimeType: string;
  size: number;
}

export function listAttachments(doc: PdfDocument): Attachment[] {
  const m = doc.m;
  const out: Attachment[] = [];
  const n = m.FPDFDoc_GetAttachmentCount(doc.handle);
  for (let i = 0; i < n; i++) {
    const att = m.FPDFDoc_GetAttachment(doc.handle, i);
    if (!att) continue;
    const size = withAlloc(m, 4, (ptr) =>
      m.FPDFAttachment_GetFile(att, 0, 0, ptr) ? readI32(m, ptr) >>> 0 : 0,
    );
    out.push({
      index: i,
      name: readUtf16(m, (buf, len) => m.FPDFAttachment_GetName(att, buf, len)),
      description: readUtf16(m, (buf, len) => m.EPDFAttachment_GetDescription(att, buf, len)),
      mimeType: readUtf16(m, (buf, len) => m.FPDFAttachment_GetSubtype(att, buf, len)),
      size,
    });
  }
  return out;
}

export function readAttachment(doc: PdfDocument, index: number): Uint8Array {
  const m = doc.m;
  const att = m.FPDFDoc_GetAttachment(doc.handle, index);
  if (!att) throw new PdfError('NOT_FOUND', `No attachment ${index}`);
  return withAlloc(m, 4, (sizePtr) => {
    if (!m.FPDFAttachment_GetFile(att, 0, 0, sizePtr))
      throw new PdfError('INTERNAL', 'Cannot read attachment size');
    const size = readI32(m, sizePtr) >>> 0;
    return withAlloc(m, Math.max(1, size), (buf) => {
      if (!m.FPDFAttachment_GetFile(att, buf, size, sizePtr))
        throw new PdfError('INTERNAL', 'Cannot read attachment');
      return new Uint8Array(
        (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
        buf,
        size,
      ).slice();
    });
  });
}

export function addAttachment(
  doc: PdfDocument,
  name: string,
  bytes: Uint8Array,
  description = '',
  mimeType = 'application/octet-stream',
): void {
  const m = doc.m;
  if (!name.trim()) throw new PdfError('INVALID_ARGUMENT', 'Attachment name is required');
  const att = withUtf16(m, name, (ptr) => m.FPDFDoc_AddAttachment(doc.handle, ptr));
  if (!att) throw new PdfError('INVALID_ARGUMENT', `An attachment named "${name}" already exists`);
  const ptr = writeBytes(m, bytes);
  try {
    if (!m.FPDFAttachment_SetFile(att, doc.handle, ptr, bytes.length)) {
      throw new PdfError('INTERNAL', 'FPDFAttachment_SetFile failed');
    }
  } finally {
    free(m, ptr);
  }
  // The embedded-file stream only exists after SetFile; its /Subtype lives there.
  if (description) withUtf16(m, description, (ptr2) => m.EPDFAttachment_SetDescription(att, ptr2));
  if (mimeType) m.EPDFAttachment_SetSubtype(att, mimeType);
}

export function deleteAttachment(doc: PdfDocument, index: number): void {
  if (!doc.m.FPDFDoc_DeleteAttachment(doc.handle, index))
    throw new PdfError('NOT_FOUND', `No attachment ${index}`);
}
