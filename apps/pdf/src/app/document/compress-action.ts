// SPDX-License-Identifier: Apache-2.0
/** The Compress command, shared by its dialog and the agent. */
import { compressDocument } from '@/engine/pdfium/compress';
import { encodeJpegInBrowser } from './jpegEncoder';
import { runDocumentOp, type DocumentOpGuard } from './runDocumentOp';

export const COMPRESS_PRESETS = {
  high: { maxDpi: 300, jpegQuality: 90 },
  medium: { maxDpi: 150, jpegQuality: 75 },
  low: { maxDpi: 96, jpegQuality: 55 },
} as const;

export function compressPdf(
  preset: keyof typeof COMPRESS_PRESETS,
  options: {
    removeMetadata: boolean;
    flattenAnnotations: boolean;
    /** Pages done of the page count, after each page. */
    onProgress?: (done: number, total: number) => void;
  },
  guard: DocumentOpGuard = {},
): Promise<boolean> {
  return runDocumentOp(
    'compress',
    async (doc) => {
      await compressDocument(doc, { ...COMPRESS_PRESETS[preset], ...options }, encodeJpegInBrowser);
    },
    {
      ...guard,
      // a result that is not smaller is dropped, unless it also removes metadata or flattens
      keep: (before, after) =>
        after.length < before.length || options.removeMetadata || options.flattenAnnotations,
    },
  );
}
