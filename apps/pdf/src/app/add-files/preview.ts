// SPDX-License-Identifier: Apache-2.0
/** Small previews for the Add files list: a PDF's first page, or the picture itself. */
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { userPermissions } from '@/engine/pdfium/security';
import { isPdfError } from '@/engine/errors';

interface PdfPreview {
  pageCount: number | null;
  locked: boolean;
  /** A data URL of the first page, when the browser can draw one. */
  thumbnail?: string;
}

const THUMB_WIDTH = 72;

export async function previewPdf(bytes: Uint8Array, password?: string): Promise<PdfPreview> {
  let doc: PdfDocument;
  try {
    doc = await PdfDocument.open(bytes, password);
  } catch (error) {
    if (isPdfError(error, 'NEEDS_PASSWORD') || isPdfError(error, 'WRONG_PASSWORD'))
      return { pageCount: null, locked: true };
    throw error;
  }
  try {
    // a PDF that forbids copying asks for its owner password in its row, as a locked one does
    if (!userPermissions(doc).copy) return { pageCount: doc.pageCount, locked: true };
    const preview: PdfPreview = { pageCount: doc.pageCount, locked: false };
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (context && doc.pageCount) {
      const info = doc.pageInfo(0);
      const bitmap = renderPage(doc, 0, { scale: THUMB_WIDTH / Math.max(1, info.width) });
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      context.putImageData(new ImageData(bitmap.data, bitmap.width, bitmap.height), 0, 0);
      preview.thumbnail = canvas.toDataURL('image/png');
    }
    return preview;
  } finally {
    doc.dispose();
  }
}

/** An object URL for a picture's bytes; the caller revokes it. */
export function pictureUrl(bytes: Uint8Array): string | undefined {
  try {
    return URL.createObjectURL(new Blob([bytes as BlobPart]));
  } catch {
    return undefined;
  }
}
